"use strict";

/* The reader consumes plain bibliographies and Pandoc's parsed Cite nodes.
 * It never follows bibliography paths, loads a plugin or edits prose. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PaperKeys = factory();
})(globalThis, function () {
  const MAX_BYTES = 16 * 1024 * 1024,
    MAX_RECORDS = 20000,
    MAX_CITES = 50000;
  const record = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
  const hidden =
    /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u;
  const clean = (s, limit) =>
    typeof s === "string" && s.length <= limit && s.trim().length > 0 && !hidden.test(s);
  function stop(code, en, zh) {
    const error = new Error(en);
    error.code = code;
    error.zh = zh;
    throw error;
  }
  function tooLarge() {
    stop(
      "limit",
      "Use files up to 16 MiB, 20,000 references and 50,000 citations. See the nesting limits in the guide.",
      "文件上限为 16 MiB，支持 2 万条文献、5 万处引用。嵌套限制见指南。",
    );
  }
  function badJSON() {
    stop(
      "json",
      "Choose a valid UTF-8 JSON file with no duplicate fields or invalid characters.",
      "请选择有效的 UTF-8 JSON 文件，要求无重复字段和无效字符。",
    );
  }
  function parse(text) {
    if (typeof text !== "string") badJSON();
    if (text.length > MAX_BYTES || new TextEncoder().encode(text).length > MAX_BYTES) tooLarge();
    const source = text.replace(/^\uFEFF/, "");
    // Reject shadowed fields before JSON.parse discards earlier values. Walk
    // quoted strings once. The real JSON parser checks syntax afterwards.
    const stack = [];
    let tokens = 0;
    for (let i = 0; i < source.length; i++) {
      const c = source[i];
      if (c === "{" || c === "[") {
        if (stack.length >= 96 || ++tokens > 1200000) tooLarge();
        stack.push(c === "{" ? new Set() : null);
      } else if (c === "}" || c === "]") {
        if (!stack.length) badJSON();
        stack.pop();
      } else if (c === ",") {
        if (++tokens > 1200000) tooLarge();
      } else if (c === '"') {
        const at = i;
        while (++i < source.length && source[i] !== '"') {
          if (source[i] === "\\") i++;
        }
        if (i >= source.length) badJSON();
        let end = i + 1;
        while (end < source.length && /\s/u.test(source[end])) end++;
        if (source[end] !== ":") continue;
        const set = stack.at(-1);
        if (!set) badJSON();
        let key;
        try {
          key = JSON.parse(source.slice(at, i + 1));
        } catch {
          badJSON();
        }
        if (set.has(key) || /[\ud800-\udfff]/u.test(key)) badJSON();
        set.add(key);
      }
    }
    if (stack.length) badJSON();
    try {
      return JSON.parse(source, (_, v) => {
        if (typeof v === "string" && /[\ud800-\udfff]/u.test(v)) badJSON();
        if (typeof v === "number" && (!Number.isFinite(v) || Math.abs(v) > Number.MAX_SAFE_INTEGER))
          badJSON();
        return v;
      });
    } catch {
      badJSON();
    }
  }
  function decode(bytes) {
    if (bytes.byteLength > MAX_BYTES) tooLarge();
    let text;
    try {
      text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      badJSON();
    }
    return parse(text);
  }
  function key(value) {
    if (!clean(value, 256) || /\s/u.test(value) || value === "*") {
      stop(
        "id",
        "Use string citation IDs without spaces. Wildcard citations are unsupported.",
        "请使用不含空格的字符串引用键。暂不支持通配符引用。",
      );
    }
    return value;
  }
  function doi(value) {
    if (typeof value !== "string" || value.length > 600) return null;
    const x = value.trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, "");
    // Deliberately conservative. Do not equate percent escapes, URL queries,
    // fragments, Unicode lookalikes or suffixes stripped of punctuation.
    return x.length <= 512 && /^10\.[0-9]{4,9}\/[-._;()/:A-Za-z0-9+=,\[\]<>]+$/.test(x)
      ? x.toLowerCase()
      : null;
  }
  function title(value) {
    return clean(value, 4096)
      ? value.normalize("NFC").replace(/\s+/gu, " ").trim().toLowerCase()
      : null;
  }
  function library(array) {
    if (!Array.isArray(array) || !array.length)
      stop(
        "csl",
        "Use a nonempty CSL JSON array from a reference manager.",
        "请选择由文献管理工具导出的非空 CSL JSON 数组。",
      );
    if (array.length > MAX_RECORDS) tooLarge();
    const byKey = new Map(),
      byDOI = new Map();
    for (const item of array) {
      if (!record(item))
        stop("record", "Each bibliography entry must be an object.", "每条文献都应是一个 JSON 对象。");
      const id = key(item.id);
      if (byKey.has(id))
        stop(
          "repeated",
          "Two entries have the same ID. Resolve duplicate keys before comparing.",
          "同一文献库中出现了重复引用键。请先处理重复项。",
        );
      const d = Object.hasOwn(item, "doi") ? null : doi(item.DOI);
      const row = { id, doi: d, title: title(item.title), item };
      byKey.set(id, row);
      if (d) {
        if (!byDOI.has(d)) byDOI.set(d, []);
        byDOI.get(d).push(row);
      }
    }
    return { byKey, byDOI };
  }
  function documentKeys(doc) {
    const invalid = () =>
      stop(
        "document",
        "Use Pandoc JSON made before citeproc. A Markdown file or rendered document cannot give a reliable list.",
        "请使用执行 citeproc 之前生成的 Pandoc JSON。不能直接从 Markdown 或排版结果可靠地读取引用。",
      );
    if (
      !record(doc) ||
      !Array.isArray(doc["pandoc-api-version"]) ||
      doc["pandoc-api-version"][0] !== 1 ||
      !Array.isArray(doc.blocks) ||
      !record(doc.meta)
    )
      invalid();
    if (Object.hasOwn(doc.meta, "references") || Object.hasOwn(doc.meta, "nocite")) {
      stop(
        "inline",
        "Inline references and nocite can change resolution. Use a single external bibliography without nocite.",
        "内嵌文献和 nocite 会影响引用解析。请使用单一外部文献库，且不含 nocite。",
      );
    }
    // A short plain-text window for local inspection. Never include it in
    // counts, details or the new library. Rendered fallback text and source
    // paths are ignored. Separate paragraphs and footnotes get separate runs.
    const found = new Map(),
      context = new Map();
    let uses = 0,
      groups = 0;
    const paragraph = new Set(["Para", "Plain", "Header", "MetaInlines"]);
    function finish(run) {
      if (!run.marks.length) return;
      const text = run.parts.join("");
      for (const [group, where] of run.marks) {
        const left = text.slice(Math.max(0, where - 124), where).replace(/^[\udc00-\udfff]/, "");
        const right = text.slice(where + 1, where + 91).replace(/[\ud800-\udbff]$/, "");
        const a = left
          .split(/[.!?。！？]\s*/u)
          .at(-1)
          .trim();
        const b = right.split(/[.!?。！？]/u)[0].trim();
        context.set(group, { before: a, after: b });
      }
    }
    const walk = (node, inCite = false, parent = null) => {
      if (Array.isArray(node)) {
        for (const part of node) walk(part, inCite, parent);
        return;
      }
      if (!record(node)) return;
      if (node.t === "Div" && node.c?.[0]?.[0] === "refs") invalid();
      const own = paragraph.has(node.t) && !inCite;
      const run = own ? { parts: [], marks: [], length: 0 } : parent;
      if (run && !inCite) {
        let s = "";
        if (node.t === "Str" && typeof node.c === "string")
          s = node.c.replace(/[\u0000-\u001f\u007f-\u009f\u061c\u202a-\u202e\u2066-\u2069]/gu, " ");
        else if (["Space", "SoftBreak", "LineBreak"].includes(node.t)) s = " ";
        else if (["Code", "Math", "RawInline", "Image"].includes(node.t)) s = "…";
        else if (node.t === "Cite") {
          run.marks.push([groups + 1, run.length]);
          s = "…";
        }
        if (s) {
          run.parts.push(s);
          run.length += s.length;
        }
      }
      if (node.t === "Cite") {
        if (
          inCite ||
          !Array.isArray(node.c) ||
          node.c.length !== 2 ||
          !Array.isArray(node.c[0]) ||
          !node.c[0].length ||
          !Array.isArray(node.c[1])
        )
          invalid();
        groups++;
        for (const cite of node.c[0]) {
          if (
            !record(cite) ||
            !["NormalCitation", "AuthorInText", "SuppressAuthor"].includes(cite.citationMode?.t) ||
            !Array.isArray(cite.citationPrefix) ||
            !Array.isArray(cite.citationSuffix)
          )
            invalid();
          if (++uses > MAX_CITES) tooLarge();
          const id = key(cite.citationId);
          if (!found.has(id)) found.set(id, []);
          found.get(id).push(groups);
        }
      }
      for (const child of Object.values(node)) walk(child, inCite || node.t === "Cite", run);
      if (own) finish(run);
    };
    walk(doc.meta);
    walk(doc.blocks);
    if (!uses)
      stop(
        "empty",
        "No Pandoc citation nodes found. Check the input format and the citations extension.",
        "没有找到 Pandoc 引用节点，请检查输入格式及 citations 扩展。",
      );
    return { found, uses, groups, context, bibliography: Object.hasOwn(doc.meta, "bibliography") };
  }

  // Mirror the plain bibliographic subset used by bibliography.py. Never
  // spread an imported object into an export. Custom fields, URLs, notes,
  // attachment paths, markup in rich-text bodies and private tags can ride
  // along with a manager export. The result is for the manuscript owner.
  const types = new Set(
    "article article-journal article-magazine article-newspaper bill book broadcast chapter classic collection dataset document entry entry-dictionary entry-encyclopedia event figure graphic hearing interview legal_case legislation manuscript map motion_picture musical_score pamphlet paper-conference patent performance periodical personal_communication post post-weblog regulation report review review-book software song speech standard thesis treaty webpage".split(
      " ",
    ),
  );
  const textFields =
    "container-title container-title-short collection-title publisher publisher-place event-title event-place language genre ISBN ISSN title-short".split(
      " ",
    );
  const numericFields = "volume issue page edition number collection-number".split(" ");
  const roles = ["author", "editor", "translator"];
  const nameFields = "family given literal suffix dropping-particle non-dropping-particle".split(" ");
  const normalized = (s) => s.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();
  function names(value) {
    if (!Array.isArray(value) || !value.length || value.length > 500) return null;
    const out = [];
    for (const raw of value) {
      if (!record(raw) || Object.keys(raw).some((k) => !nameFields.includes(k))) return null;
      const author = {};
      for (const k of nameFields) {
        if (!Object.hasOwn(raw, k)) continue;
        if (!clean(raw[k], 512)) return null;
        author[k] = raw[k];
      }
      if (author.literal ? Object.keys(author).length !== 1 : !author.family) return null;
      out.push(author);
    }
    return out;
  }
  function issued(x) {
    if (!record(x) || Object.keys(x).length !== 1) return null;
    if (clean(x.literal, 160)) return { literal: x.literal };
    const dates = x["date-parts"];
    if (!Array.isArray(dates) || !dates.length || dates.length > 2) return null;
    const parts = [];
    for (const raw of dates) {
      if (!Array.isArray(raw) || raw.length < 1 || raw.length > 3) return null;
      const a = raw.map((n) => (typeof n === "string" && /^[0-9]{1,4}$/.test(n) ? Number(n) : n));
      if (!a.every(Number.isSafeInteger)) return null;
      parts.push(a);
      const [year, m = 1, d = 1] = a;
      if (year < 1 || year > 9999 || m < 1 || m > 12 || d < 1 || d > 31) return null;
      const date = new Date(0);
      date.setUTCFullYear(year, m - 1, d);
      if (date.getUTCMonth() !== m - 1) return null;
    }
    return { "date-parts": parts };
  }
  function plain(item) {
    if (!item?.title || !item.doi || !types.has(item.item.type)) return null;
    const src = item.item;
    const ref = { id: src.id, type: src.type, title: src.title, DOI: item.doi };
    for (const field of textFields) {
      if (!Object.hasOwn(src, field)) continue;
      if (!clean(src[field], 4096)) return null;
      ref[field] = src[field];
    }
    for (const field of numericFields) {
      if (!Object.hasOwn(src, field)) continue;
      if (!Number.isSafeInteger(src[field]) && !clean(src[field], 512)) return null;
      ref[field] = src[field];
    }
    for (const role of roles) {
      if (!Object.hasOwn(src, role)) continue;
      const entries = names(src[role]);
      if (!entries) return null;
      ref[role] = entries;
    }
    if (Object.hasOwn(src, "issued")) {
      const date = issued(src.issued);
      if (!date) return null;
      ref.issued = date;
    }
    return ref;
  }
  function creators(ref) {
    return JSON.stringify(
      roles.map((role) => ref[role]),
      (_, v) => (typeof v === "string" ? normalized(v) : v),
    );
  }
  function year(ref) {
    if (!ref.issued) return "";
    if (ref.issued.literal) return normalized(ref.issued.literal);
    return ref.issued["date-parts"].map((d) => String(d[0])).join("/");
  }
  function issue(old, prev, options, usedDOI) {
    if (!old) return "notInOld";
    if (!old.doi) return "oldDOI";
    if (usedDOI.get(old.doi) > 1) return "aliases";
    if (options.length === 0) return "notFound";
    if (options.length > 1) return "multiple";
    const match = options[0];
    if (!old.title || !match.title || old.title !== match.title) return "title";
    if (old.item.type !== match.item.type) return "type";
    const next = plain(match);
    if (!prev || !next) return "format";
    if (creators(prev) !== creators(next)) return "creator";
    if (year(prev) !== year(next)) return "year";
    return null;
  }

  // Follow old key -> current key for the SAME work. This exposes exchanges
  // and longer cycles. Never run search-and-replace in mapping order.
  function rotations(rows) {
    const edges = new Map(
      rows.filter((r) => !r.issue && r.id !== r.match.id).map((r) => [r.id, r.match.id]),
    );
    const complete = new Set(),
      out = [];
    for (const start of edges.keys()) {
      if (complete.has(start)) continue;
      const order = [],
        at = new Map();
      let id = start;
      while (edges.has(id) && !complete.has(id)) {
        if (at.has(id)) {
          out.push(order.slice(at.get(id)));
          break;
        }
        at.set(id, order.length);
        order.push(id);
        id = edges.get(id);
      }
      for (const x of order) complete.add(x);
    }
    return out;
  }
  function audit(original, updated, doc) {
    const a = library(original),
      b = library(updated);
    const { found, uses, groups, bibliography, context } =
      doc === undefined
        ? {
            found: new Map(original.map((item) => [item.id, []])),
            uses: null,
            groups: null,
            bibliography: false,
          }
        : documentKeys(doc);
    const usedDOI = new Map(),
      rows = [];
    for (const id of found.keys()) {
      const d = a.byKey.get(id)?.doi;
      if (d) usedDOI.set(d, (usedDOI.get(d) || 0) + 1);
    }
    const result = {
      scope: uses === null ? "library" : "document",
      original: original.length,
      updated: updated.length,
      keys: found.size,
      citations: uses,
      groups,
      bibliography,
      missing: 0,
      reused: 0,
      sameDOI: 0,
      unknown: 0,
      misdirected: uses === null ? null : 0,
      missingUses: uses === null ? null : 0,
      review: 0,
      reviewUses: uses === null ? null : 0,
      relinked: 0,
      omittedFields: 0,
      metadataEdits: 0,
      alignedAliases: 0,
    };
    const refs = [];
    for (const [id, places] of found) {
      const old = a.byKey.get(id);
      const current = b.byKey.get(id);
      const status = !current
        ? "missing"
        : !old?.doi || !current.doi
          ? "unknown"
          : old.doi === current.doi
            ? "sameDOI"
            : "reused";
      result[status]++;
      if (uses !== null && status === "reused") result.misdirected += places.length;
      if (uses !== null && status === "missing") result.missingUses += places.length;
      const matches = old?.doi ? (b.byDOI.get(old.doi) ?? []) : [];
      const match = matches.length === 1 ? matches[0] : null;
      const previous = plain(old);
      const problem = issue(old, previous, matches, usedDOI);
      let edits = [];
      if (problem) {
        result.review++;
        if (uses !== null) result.reviewUses += places.length;
      } else {
        if (id !== match.id) result.relinked++;
        const ref = plain(match);
        ref.id = id;
        edits = [...new Set([...Object.keys(previous), ...Object.keys(ref)])].filter(
          (k) => JSON.stringify(previous[k]) !== JSON.stringify(ref[k]),
        );
        // Pandoc resolves CSL id, even when a manager emits a different
        // citation-key. Never use such an alias as a second matching key.
        if (Object.hasOwn(match.item, "citation-key")) {
          ref["citation-key"] = id;
          if (match.item["citation-key"] !== id) result.alignedAliases++;
        }
        refs.push(ref);
        result.omittedFields += Object.keys(match.item).length - Object.keys(ref).length;
        if (edits.length) result.metadataEdits++;
      }
      rows.push({
        id,
        places,
        status,
        old,
        current,
        match,
        alternatives: matches.length,
        issue: problem,
        edits,
      });
    }
    const cycles = rotations(rows);
    result.cycles = cycles.length;
    result.cycleKeys = cycles.reduce((n, group) => n + group.length, 0);
    result.status = result.review ? "review" : result.relinked ? "relink" : "clear";
    return { summary: result, rows, cycles, context, refs: result.review ? null : refs };
  }
  function details(result) {
    const short = (row) =>
      row ? { id: row.id, doi: row.doi, title: row.title ? row.item.title : null } : null;
    return {
      schema: "papertrail.keys.details.v1",
      summary: result.summary,
      cycles: result.cycles,
      rows: result.rows.map(
        ({ id, places, status, old, current, match, alternatives, issue, edits }) => ({
          id,
          places,
          status,
          old: short(old),
          current: short(current),
          match: short(match),
          alternatives,
          issue,
          edits,
        }),
      ),
    };
  }
  function counts(result) {
    return { schema: "papertrail.keys.counts.v1", ...result.summary };
  }
  function bibliography(result) {
    if (!result.refs)
      stop(
        "review",
        "Resolve all review items before exporting a bibliography.",
        "请处理全部待核对项后再导出文献库。",
      );
    const text = JSON.stringify(result.refs, null, 2) + "\n";
    if (new TextEncoder().encode(text).length > MAX_BYTES) tooLarge();
    return text;
  }
  return { MAX_BYTES, parse, decode, doi, library, documentKeys, audit, counts, details, bibliography };
});
