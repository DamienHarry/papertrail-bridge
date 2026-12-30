#!/usr/bin/env node
"use strict";

const { read } = require("./keys.cjs");
const D = require("./src/drafts.js");
const HELP = [
  "Usage: node drafts.cjs BEFORE.json AFTER.json LIBRARY.json [UPDATED.json] [options]",
  "",
  "Compare two Pandoc documents before citeproc. Supply a CSL JSON array for",
  "the original and, optionally, a different CSL JSON array for the revision.",
  "  --counts     Print counts as JSON. The default is a short text summary.",
  "  --details    Private JSON including IDs, DOIs and two possible pairings.",
  "  --pair I=J   Confirm a corresponding pair of cited blocks. Repeat as needed.",
  "               Uses the 1-based numbers in --details. Inspect the drafts first.",
  "  --pandoc     Read Markdown and BibLaTeX through a trusted local Pandoc 3.",
  "  --check      Exit 1 for review, including ambiguous or unpaired text.",
  "  --zh         Print messages in Chinese.",
  "",
  "Use -- before filenames starting with a dash. Invalid input returns 2.",
  "The command never follows bibliography paths or writes files.",
].join("\n");

function parse(args) {
  function invalid() {
    throw Object.assign(Error("Invalid arguments. See node drafts.cjs --help."), {
      zh: "参数无效。请运行 node drafts.cjs --help 查看用法。",
    });
  }
  let end = false;
  const names = [],
    pairs = [],
    options = {};
  for (let i = 0; i < args.length; i++) {
    const value = args[i];
    if (!end && value === "--") {
      end = true;
      continue;
    }
    if (!value) invalid();
    if (end || !value.startsWith("-")) names.push(value);
    else if (value === "--pair") {
      const m = /^([1-9]\d{0,4})=([1-9]\d{0,4})$/.exec(args[++i]);
      if (!m) invalid();
      pairs.push([Number(m[1]), Number(m[2])]);
    } else if (/^--(?:counts|details|pandoc|check|zh)$/.test(value)) {
      const name = value.slice(2);
      if (Object.hasOwn(options, name)) invalid();
      options[name] = true;
    } else invalid();
  }
  if (names.length < 3 || names.length > 4 || (options.counts && options.details)) invalid();
  return { names, pairs, ...options };
}
function brief(s, zh) {
  const range = s.minimum === s.maximum ? String(s.minimum) : s.minimum + "–" + s.maximum;
  const pattern =
    s.sameUses === null
      ? ["unverified", "待核实"]
      : s.sameUses
        ? ["equal", "一致"]
        : ["different", "不同"];
  const lines = zh
    ? [
        s.review ? "需要复核" : "在可比段落内未见引用变化",
        `两版分别引用 ${s.before.uses} 次和 ${s.after.uses} 次。各 DOI 引用次数${pattern[1]}。`,
        `配对 ${s.paired} 段，${s.paired ? range + " 段的出处、顺序或标注发生变化" : "没有可比较的段落"}。`,
        `未配对 ${s.extraBefore} / ${s.extraAfter} 段。引用待核实的组涉及 ${s.unresolvedBefore} / ${s.unresolvedAfter} 段。`,
        `已确认 ${s.pinned} 对。另有 ${s.uncertainGroups} 组存在多种配法。`,
        s.before.bibliography || s.after.bibliography
          ? "只使用提供的文献库，未读取稿件里的 bibliography 路径。"
          : "",
      ]
    : [
        s.review ? "Review needed" : "No attachment changes detected in comparable blocks",
        `Citations ${s.before.uses} → ${s.after.uses}. Counts per DOI are ${pattern[0]}.`,
        s.paired
          ? `Paired ${s.paired} blocks. ${range} changed source, order or annotation.`
          : "No comparable blocks.",
        `Unpaired ${s.extraBefore} / ${s.extraAfter}. Blocks in groups with unresolved IDs ${s.unresolvedBefore} / ${s.unresolvedAfter}.`,
        `Confirmed ${s.pinned} pairs. ${s.uncertainGroups} groups admit multiple pairings.`,
        s.before.bibliography || s.after.bibliography
          ? "Using supplied libraries only. Bibliography paths were ignored."
          : "",
      ];
  return lines.filter(Boolean).join("\n");
}
function main(args) {
  if (args.length === 1 && args[0] === "--help") {
    console.log(HELP);
    return 0;
  }
  const { names, pairs, pandoc, counts, details, check, zh } = parse(args);
  const report = D.compare(
    read(names[0], pandoc, true),
    read(names[1], pandoc, true),
    read(names[2], pandoc),
    names.length === 4 ? read(names[3], pandoc) : undefined,
  );
  const result = pairs.length ? D.match(report, pairs) : report;
  console.log(
    details
      ? JSON.stringify(D.details(result), null, 2)
      : counts
        ? JSON.stringify(D.counts(result), null, 2)
        : brief(result.summary, zh),
  );
  return check && result.summary.review ? 1 : 0;
}
if (require.main === module) {
  const args = process.argv.slice(2);
  try {
    process.exitCode = main(args);
  } catch (error) {
    const zh = args.includes("--zh");
    console.error(
      error.zh
        ? zh
          ? error.zh
          : error.message
        : zh
          ? "处理失败，请检查输入文件。"
          : "Could not compare the files. Check the input.",
    );
    process.exitCode = 2;
  }
}
module.exports = { parse, main };
