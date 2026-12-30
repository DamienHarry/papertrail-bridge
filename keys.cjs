#!/usr/bin/env node
"use strict";

/* No network calls. Input is always read-only. Bibliographies are written
 * only on explicit request, only to a fresh file and never on partial matches. */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const K = require("./src/keys.js");
const HELP = [
  "Usage: node keys.cjs ORIGINAL.json UPDATED.json [options]",
  "",
  "Use two CSL JSON libraries. By default, inspect all original IDs.",
  "  --document FILE  Limit the audit to Cite nodes in Pandoc JSON before citeproc.",
  "  --pandoc         Also allow .md documents and .bib, .biblatex, .bibtex sources.",
  "                   Requires a trusted Pandoc 3 on PATH. Uses --sandbox on stdin.",
  "  --counts         Machine-readable counts only (default is short plain text).",
  "  --details        Private JSON with keys, DOIs, titles and group numbers.",
  "  --out FILE       Create a private .json bibliography using the original keys.",
  "                   Fails if the file exists. Check the report before using it.",
  "  --check          Exit 1 for reused keys, missing or unverified IDs and review items.",
  "  --zh             Print short messages in Chinese.",
  "",
  "Exit 0 on success, 1 for a failed check or blocked export, 2 for input errors.",
].join("\n");

function invalid() {
  throw Object.assign(Error("Use --help to check options."), { zh: "请用 --help 查看用法。" });
}
function parse(args) {
  const names = [],
    options = {};
  let end = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!end && arg === "--") {
      end = true;
      continue;
    }
    if (end || !arg.startsWith("-")) {
      if (!arg.length) invalid();
      names.push(arg);
      continue;
    }
    if (!/^--(?:document|out|check|counts|details|zh|pandoc)$/.test(arg)) invalid();
    const opt = arg.slice(2);
    if (Object.hasOwn(options, opt)) invalid();
    if (opt === "document" || opt === "out") {
      if (!args[i + 1] || args[i + 1].startsWith("-")) invalid();
      options[opt] = args[++i];
    } else options[opt] = true;
  }
  if (
    names.length !== 2 ||
    (options.counts && options.details) ||
    (options.out && path.extname(options.out).toLowerCase() !== ".json")
  )
    invalid();
  return { names, ...options };
}
function read(file, convert = false, document = false) {
  let fd,
    buffer,
    used = 0;
  try {
    if (!fs.statSync(file).isFile()) throw Error();
    fd = fs.openSync(file, "r");
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size > K.MAX_BYTES) throw Error();
    buffer = Buffer.alloc(stat.size + 1);
    while (used < buffer.length) {
      const n = fs.readSync(fd, buffer, used, buffer.length - used, null);
      if (n === 0) break;
      used += n;
    }
    if (used !== stat.size) throw Error();
  } catch {
    throw Object.assign(Error("Input must be a readable, unchanged file up to 16 MiB."), {
      zh: "请提供可读取、内容未变化且不超过 16 MiB 的文件。",
    });
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  const data = buffer.subarray(0, used);
  if (!convert) return K.decode(data);
  const ext = path.extname(file).toLowerCase();
  if ([".json", ".csljson"].includes(ext)) return K.decode(data);
  const format = document
    ? [".md", ".markdown"].includes(ext)
      ? "markdown"
      : null
    : [".bib", ".biblatex"].includes(ext)
      ? "biblatex"
      : ext === ".bibtex"
        ? "bibtex"
        : null;
  if (!format) invalid();
  // The user opts in to a trusted local Pandoc binary. No shell, filenames,
  // document-supplied filters, bibliography settings or renderer arguments.
  const proc = spawnSync(
    "pandoc",
    ["--sandbox", "--fail-if-warnings", "--from", format, "--to", document ? "json" : "csljson"],
    { input: data, windowsHide: true, timeout: 18000, maxBuffer: K.MAX_BYTES },
  );
  if (proc.status !== 0 || proc.error || proc.stderr?.length) {
    throw Object.assign(
      Error("Pandoc could not read this file cleanly. Check Pandoc 3, format, warnings and file size."),
      { zh: "Pandoc 转换未能通过。请检查 Pandoc 3、输入格式、警告和文件大小。" },
    );
  }
  return K.decode(proc.stdout);
}
function write(file, content) {
  try {
    fs.writeFileSync(file, content, { encoding: "utf8", flag: "wx", mode: 0o600, flush: true });
  } catch {
    throw Object.assign(
      Error("Could not create the new bibliography. Use a fresh path and check storage."),
      { zh: "无法创建文献库。请使用新路径并检查可用空间。" },
    );
  }
}
function simple(s, zh) {
  const t = (a, b) => (zh ? b : a);
  const lines = [
    s.scope === "document"
      ? t(
          s.citations + " citations in " + s.groups + " groups · " + s.keys + " keys",
          s.groups + " 组共 " + s.citations + " 处引用，使用 " + s.keys + " 个键",
        )
      : t(s.keys + " original keys · library only", s.keys + " 个旧键，检查范围为旧文献库"),
    t(
      s.missing +
        " missing · " +
        s.reused +
        " reused · " +
        s.unknown +
        " unknown · " +
        s.sameDOI +
        " same DOI",
      s.missing +
        " 个缺失，" +
        s.reused +
        " 个指向其他文献，" +
        s.unknown +
        " 个身份不明，" +
        s.sameDOI +
        " 个 DOI 一致",
    ),
    s.scope === "document"
      ? t(
          s.misdirected + " citations now point to a different DOI",
          s.misdirected + " 处引用现在指向不同的 DOI",
        )
      : null,
    t(
      s.relinked + " keys can be restored · " + s.cycles + " cycles · " + s.review + " need review",
      s.relinked + " 个键可还原，" + s.cycles + " 组循环错位，" + s.review + " 个需核对",
    ),
    s.review
      ? t(
          "Export blocked. Use --details to inspect locally.",
          "已暂停导出。可用 --details 在本机核对。",
        )
      : t(
          s.metadataEdits + " refreshed entries · " + s.omittedFields + " extra fields left out",
          s.metadataEdits + " 条书目信息有更新，略去 " + s.omittedFields + " 个额外字段",
        ),
    s.alignedAliases
      ? t(
          "Reassigned citation-key fields · " + s.alignedAliases,
          "已对齐的 citation-key 字段数为 " + s.alignedAliases,
        )
      : null,
    s.bibliography
      ? t(
          "Replace the existing bibliography setting before rendering.",
          "排版前请替换原有的文献库设置。",
        )
      : null,
  ];
  return lines.filter(Boolean).join("\n");
}
function main(args) {
  if (args.length === 1 && args[0] === "--help") {
    console.log(HELP);
    return 0;
  }
  const opts = parse(args);
  const report = K.audit(
    read(opts.names[0], opts.pandoc),
    read(opts.names[1], opts.pandoc),
    opts.document ? read(opts.document, opts.pandoc, true) : undefined,
  );
  const s = report.summary;
  if (opts.out && report.refs) write(opts.out, K.bibliography(report));
  const data = opts.details ? K.details(report) : opts.counts ? K.counts(report) : null;
  console.log(data ? JSON.stringify(data, null, 2) : simple(s, opts.zh));
  if (opts.out && s.review) return 1;
  if (opts.out && !data)
    console.log(
      opts.zh
        ? "已保存新文献库。请用它替换本稿的文献来源，并重新排版核对。"
        : "New bibliography saved. Use it as this manuscript’s only source and check the rendered output.",
    );
  return opts.check && (s.review || s.reused || s.missing || s.unknown) ? 1 : 0;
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
          ? "处理失败。请检查输入及本地存储。"
          : "Could not finish. Check files and local storage.",
    );
    process.exitCode = 2;
  }
}
module.exports = { parse, main, read };
