"use strict";

/* Compare the attachments in two manuscripts. No dependency on the display
 * style, the reference numbers assigned by citeproc or paragraph order. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./keys.js"));
  else root.PaperDrafts = factory(root.PaperKeys);
})(globalThis, function (K) {
  function stop(code, en, zh) {
    throw Object.assign(Error(en), { code, zh });
  }
  // Intern values, never digests. Exact equality matters even for long or
  // almost identical paragraphs. The tables are shared across both drafts.
  function tokens() {
    const ids = new Map();
    return (value) => {
      const text = JSON.stringify(value);
      if (!ids.has(text)) ids.set(text, ids.size + 1);
      return ids.get(text);
    };
  }
  const canonical = (value) => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((k) => [k, canonical(value[k])]),
      );
    return value;
  };
  const anchorTypes = new Set([
    "Para",
    "Plain",
    "Header",
    "MetaInlines",
    "LineBlock",
    "DefinitionList",
    "Table",
    "Figure",
  ]);
  function scan(doc, library, id) {
    let inventory;
    try {
      inventory = K.documentKeys(doc);
    } catch (error) {
      if (error.code !== "empty") throw error;
      inventory = {
        uses: 0,
        groups: 0,
        context: new Map(),
        bibliography: Object.hasOwn(doc.meta, "bibliography"),
      };
    }
    const blocks = [],
      totals = new Map(),
      refs = new Map();
    let uses = 0,
      groups = 0,
      unknown = 0;
    function reference(cite) {
      const key = cite.citationId;
      let ref = refs.get(key);
      if (!ref) {
        const entry = library.byKey.get(key);
        const doi = entry?.doi || null;
        const problem = !entry
          ? "missing"
          : !doi
            ? "doi"
            : library.byDOI.get(doi).length !== 1
              ? "multiple"
              : null;
        ref = {
          key,
          doi,
          problem,
          title: typeof entry?.item.title === "string" ? entry.item.title : "",
          number: refs.size + 1,
          target: problem ? null : id(["doi", doi]),
        };
        refs.set(key, ref);
      }
      uses++;
      if (ref.problem) unknown++;
      else totals.set(ref.target, (totals.get(ref.target) || 0) + 1);
      return {
        ref,
        mode: cite.citationMode.t,
        prefix: canonical(cite.citationPrefix),
        suffix: canonical(cite.citationSuffix),
      };
    }
    // Keep the hole's position. A citation crossing even a single word must
    // not be paired to the other draft by accident. A nested footnote owns
    // its paragraphs separately. Its body is never the parent's anchor.
    function visit(v, owner, area) {
      if (Array.isArray(v)) return v.map((x) => visit(x, owner, area));
      if (v === null || typeof v !== "object") return v;
      const kind = v.t;
      if (kind === "Cite") {
        if (!owner)
          stop(
            "scope",
            "A citation has no supported text block. Inspect the Pandoc input.",
            "有引用位于不支持的文本结构内。请检查 Pandoc 输入。",
          );
        owner.sites.push({ number: ++groups, items: v.c[0].map(reference) });
        return { t: "Cite", position: owner.sites.length };
      }
      if (kind === "SoftBreak" && Object.keys(v).length === 1) return { t: "Space" };
      const own = anchorTypes.has(kind);
      const run = own ? { kind, sites: [], area } : owner;
      const entries = Object.keys(v).map((key) => [key, visit(v[key], run, area)]);
      if (!run) return null;
      const value = Object.fromEntries(entries.sort(([a], [b]) => (a === b ? 0 : a < b ? -1 : 1)));
      if (!own) return value;
      if (run.sites.length) {
        run.anchor = id(["block", area, value]);
        run.first = run.sites[0].number;
        run.context = inventory.context.get(run.first) || null;
        const map = (fn) => run.sites.map((s) => s.items.map(fn));
        run.targets = id(["targets", map((x) => x.ref.target)]);
        run.keys = id(["keys", map((x) => x.ref.key)]);
        run.modifiers = id(["extra", map((x) => [x.mode, x.prefix, x.suffix])]);
        run.signature = id(["attachment", run.targets, run.modifiers]);
        run.unknown = run.sites.some((s) => s.items.some((x) => x.ref.problem));
        blocks.push(run);
      }
      return { t: kind };
    }
    for (const [k, value] of Object.entries(doc.meta)) visit(value, null, ["meta", k]);
    visit(doc.blocks, null, "body");
    if (groups !== inventory.groups || uses !== inventory.uses)
      stop(
        "count",
        "Citation counts disagree. Inspect the document structure.",
        "引用计数不一致，请检查文档结构。",
      );
    blocks.sort((a, b) => a.first - b.first);
    blocks.forEach((b, i) => {
      b.number = i + 1;
    });
    return {
      blocks,
      totals,
      refs: [...refs.values()],
      uses,
      groups,
      unknown,
      bibliography: inventory.bibliography,
    };
  }

  // Each witness pairs as many blocks as possible. See docs/drafts.md for
  // the rotation proof. Two tallies and one cyclic shift replace a dense
  // assignment matrix, even when thousands of paragraphs are identical.
  function witnesses(left, right) {
    const buckets = new Map();
    for (const [side, blocks] of [
      [0, left],
      [1, right],
    ])
      for (const block of blocks) {
        const s = block.signature;
        if (!buckets.has(s)) buckets.set(s, [[], []]);
        buckets.get(s)[side].push(block);
      }
    const min = [],
      max = [],
      orderedA = [],
      orderedB = [],
      remainingA = [],
      remainingB = [];
    let shift = 0;
    const pad = (pairs, a, b) => {
      for (let i = 0; i < Math.max(a.length, b.length); i++)
        pairs.push([a[i] || null, b[i] || null]);
    };
    for (const [a, b] of buckets.values()) {
      if (a.length && b.length)
        shift = Math.max(shift, orderedB.length + b.length - orderedA.length);
      const count = Math.min(a.length, b.length);
      for (let i = 0; i < count; i++) min.push([a[i], b[i]]);
      for (let i = count; i < a.length; i++) remainingA.push(a[i]);
      for (let i = count; i < b.length; i++) remainingB.push(b[i]);
      for (const x of a) orderedA.push(x);
      for (const y of b) orderedB.push(y);
    }
    pad(min, remainingA, remainingB);
    const n = Math.max(left.length, right.length);
    for (let i = 0; i < n; i++) max.push([orderedA[i] || null, orderedB[(i + shift) % n] || null]);
    return { min, max };
  }
  function classify(a, b) {
    if (!a) return "added";
    if (!b) return "removed";
    if (a.targets !== b.targets) return a.modifiers === b.modifiers ? "source" : "both";
    if (a.modifiers !== b.modifiers) return "format";
    return a.keys === b.keys ? "same" : "renamed";
  }
  const changed = (a, b) => !!(a && b && a.signature !== b.signature);
  const byNumber = (a, b) =>
    (a.a?.number ?? Infinity) - (b.a?.number ?? Infinity) ||
    (a.b?.number ?? Infinity) - (b.b?.number ?? Infinity);
  function compare(before, after, oldLibrary, newLibrary = oldLibrary) {
    const id = tokens();
    function from(fileIndex, get) {
      try {
        return get();
      } catch (error) {
        error.fileIndex = fileIndex;
        throw error;
      }
    }
    const original = from(2, () => K.library(oldLibrary));
    const current = oldLibrary === newLibrary ? original : from(3, () => K.library(newLibrary));
    const left = from(0, () => scan(before, original, id));
    const right = from(1, () => scan(after, current, id));
    const buckets = new Map();
    for (const [side, { blocks }] of [
      [0, left],
      [1, right],
    ])
      for (const b of blocks) {
        if (!buckets.has(b.anchor)) buckets.set(b.anchor, [[], []]);
        buckets.get(b.anchor)[side].push(b);
      }
    const sameUses =
      left.unknown || right.unknown
        ? null
        : left.totals.size === right.totals.size &&
          [...left.totals].every(([key, n]) => right.totals.get(key) === n);
    return match({ left, right, buckets, sameUses });
  }
  function match(input, pairs = []) {
    const { left, right, buckets, sameUses } = input;
    const fixed = new Map(),
      taken = new Set(),
      pins = [];
    function invalid() {
      stop(
        "pin",
        "Choose distinct block numbers with identical text and citation positions, all with unique DOIs.",
        "请选择两版中正文和引用位置相同、DOI 唯一且尚未配对的段落编号。",
      );
    }
    if (!Array.isArray(pairs)) invalid();
    for (const entry of pairs) {
      if (!Array.isArray(entry) || entry.length !== 2 || !entry.every(Number.isSafeInteger))
        invalid();
      const [i, j] = entry,
        a = left.blocks[i - 1],
        b = right.blocks[j - 1];
      if (!a || !b || a.anchor !== b.anchor || fixed.has(a) || taken.has(b)) invalid();
      fixed.set(a, b);
      taken.add(b);
      pins.push([i, j]);
    }
    const min = [],
      max = [],
      groups = new Map();
    const stats = {
      paired: 0,
      minimum: 0,
      maximum: 0,
      extraBefore: 0,
      extraAfter: 0,
      uncertainGroups: 0,
      unresolvedBefore: 0,
      unresolvedAfter: 0,
      pinned: fixed.size,
    };
    for (const [anchor, [before, after]] of buckets) {
      const blocked = before.some((x) => x.unknown) || after.some((x) => x.unknown);
      const group = { before, after, blocked, minimum: 0, maximum: 0, ambiguous: false };
      groups.set(anchor, group);
      if (blocked) {
        if (before.some((x) => fixed.has(x))) invalid();
        stats.unresolvedBefore += before.length;
        stats.unresolvedAfter += after.length;
        const hold = (a, b) => {
          const row = { a, b, status: "unresolved", fixed: false, group };
          min.push(row);
          max.push(row);
        };
        for (const x of before) hold(x, null);
        for (const y of after) hold(null, y);
        continue;
      }
      const openA = before.filter((x) => !fixed.has(x)),
        openB = after.filter((y) => !taken.has(y));
      group.ambiguous = !!(
        openA.length &&
        openB.length &&
        Math.max(openA.length, openB.length) > 1
      );
      if (group.ambiguous) stats.uncertainGroups++;
      const plan = witnesses(openA, openB);
      const locked = before.filter((x) => fixed.has(x)).map((x) => [x, fixed.get(x)]);
      function emit(rows, list) {
        let count = 0;
        for (const [a, b] of list) {
          if (changed(a, b)) count++;
          rows.push({ a, b, status: classify(a, b), fixed: fixed.has(a), group });
        }
        return count;
      }
      group.minimum = emit(min, locked) + emit(min, plan.min);
      group.maximum = emit(max, locked) + emit(max, plan.max);
      stats.paired += Math.min(before.length, after.length);
      stats.extraBefore += Math.max(0, before.length - after.length);
      stats.extraAfter += Math.max(0, after.length - before.length);
      stats.minimum += group.minimum;
      stats.maximum += group.maximum;
    }
    const describe = (x) => ({
      blocks: x.blocks.length,
      sites: x.groups,
      uses: x.uses,
      unknown: x.unknown,
      bibliography: x.bibliography,
    });
    const review = !!(
      !stats.paired ||
      stats.maximum ||
      stats.extraBefore ||
      stats.extraAfter ||
      stats.unresolvedBefore ||
      stats.unresolvedAfter ||
      stats.uncertainGroups
    );
    const summary = { before: describe(left), after: describe(right), sameUses, ...stats, review };
    return {
      left,
      right,
      buckets,
      sameUses,
      pins,
      groups,
      summary,
      min: min.sort(byNumber),
      max: max.sort(byNumber),
    };
  }
  function counts(result) {
    return { schema: "papertrail-drafts/1", ...result.summary };
  }
  function details(result) {
    function inventory(side) {
      return {
        references: side.refs.map(({ number, key, doi, problem }) => ({
          number,
          key,
          doi,
          problem,
        })),
        blocks: side.blocks.map(({ number, kind, sites }) => ({
          number,
          kind,
          sites: sites.map(({ number, items }) => ({
            number,
            references: items.map((x) => x.ref.number),
          })),
        })),
      };
    }
    const describe = (r) =>
      r.map(({ a, b, status, fixed }) => ({
        before: a?.number ?? null,
        after: b?.number ?? null,
        status,
        fixed,
      }));
    return {
      ...counts(result),
      pins: result.pins,
      original: inventory(result.left),
      revised: inventory(result.right),
      fewest: describe(result.min),
      most: describe(result.max),
    };
  }
  return { compare, match, counts, details };
});
