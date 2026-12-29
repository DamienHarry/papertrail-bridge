"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { spawnSync } = require("node:child_process");
const K = require("./src/keys.js");
const read = (name) => K.decode(fs.readFileSync(path.join(__dirname, "examples/keys", name + ".json")));
const demo = () => [read("original"), read("updated"), read("manuscript")];
const original = read("original");
const copy = (data) => JSON.parse(JSON.stringify(data));
const cite = (id) => ({
  t: "Cite",
  c: [
    [{ citationId: id, citationPrefix: [], citationSuffix: [], citationMode: { t: "NormalCitation" } }],
    [],
  ],
});
const doc = (...keys) => ({
  "pandoc-api-version": [1, 23, 1],
  meta: {},
  blocks: [{ t: "Para", c: keys.map(cite) }],
});
const simple = (id, tag = id) => ({
  id,
  DOI: "10.0000/demo." + tag,
  type: "article",
  title: "For " + tag,
});
const example = (fn) => {
  const [a, b, d] = demo();
  fn(a, b, d);
  return K.audit(a, b, d);
};
function refusal(fn, reason) {
  const result = example(fn);
  assert.ok(
    result.rows.some((row) => row.issue === reason),
    reason,
  );
  assert.equal(result.summary.status, "review");
  assert.equal(result.refs, null);
  assert.throws(() => K.bibliography(result), { code: "review" });
}

test("no missing keys and five misdirected mentions in six", () => {
  const result = K.audit(...demo());
  assert.deepEqual(K.counts(result), read("counts"));
  assert.deepEqual(result.cycles, [["lin24a", "lin24c", "lin24b"]]);
  assert.deepEqual(
    result.rows.map((r) => r.places),
    [[1, 4], [2, 4], [3], [5]],
  );
  assert.deepEqual(JSON.parse(K.bibliography(result)), original);
  assert.equal(result.rows[0].current.id, "lin24a");
  assert.equal(result.rows[0].match.id, "lin24c");
});
test("normalization accepts DOI resolver links, does not strip suffix punctuation", () => {
  for (const s of ["HTTPS://DOI.ORG/10.0000/X", "doi: 10.0000/X ", "http://dx.doi.org/10.0000/x"])
    assert.equal(K.doi(s), "10.0000/x");
  for (const x of [
    "prefix10.0000/a",
    "https://doi.org/10.0000/one%2Ftwo",
    "10.0000/test#new",
    "10.0000/test?ref=1",
    "10.00/x",
    "10.0000/x\u200f",
    "10.0000/",
    "10.0000/" + "a".repeat(512),
    0,
    null,
  ])
    assert.equal(K.doi(x), null);
  assert.notEqual(K.doi("10.0000/a."), K.doi("10.0000/a"));
});
test("case, NFC and ordinary spacing changes are allowed, superscripts are distinct", () => {
  const item = (s) => [{ ...simple("α", "one"), title: s }];
  assert.equal(K.audit(item("SIGNAL é"), item("Signal   e\u0301")).summary.status, "clear");
  assert.equal(K.audit(item("gain²"), item("gain2")).rows[0].issue, "title");
});
test("date refinements and page edits are visible in the refreshed bibliography", () => {
  const result = example((a, b) => {
    b[2].page = "127–138";
    b[2].issued = { "date-parts": [[2024, 2, 29]] };
  });
  assert.equal(result.summary.metadataEdits, 1);
  assert.deepEqual(result.rows[0].edits, ["page", "issued"]);
  assert.equal(result.refs[0].page, "127–138");
  assert.equal(result.refs[0].id, "lin24a");
  assert.equal(result.refs[0].DOI, original[0].DOI);
});
test("a key absent in the new library can still be restored", () => {
  const r = K.audit([simple("a")], [simple("b", "a")], doc("a", "a"));
  assert.equal(r.summary.missing, 1);
  assert.equal(r.summary.missingUses, 2);
  assert.equal(r.summary.relinked, 1);
  assert.equal(r.summary.cycles, 0);
  assert.deepEqual(r.refs, [simple("a")]);
});
test("a replacement ID outside document scope is still looked up", () => {
  const [a, b] = demo();
  const r = K.audit(a, b, doc("lin24c", "lin24a"));
  assert.equal(r.summary.keys, 2);
  assert.equal(r.summary.reused, 2);
  assert.equal(r.summary.cycles, 0);
  assert.deepEqual(r.refs, [original[2], original[0]]);
});
test("a chain is not a cycle, input order does not change identity", () => {
  const a = [simple("x"), simple("y"), simple("z")];
  const b = [simple("y", "x"), simple("z", "y"), simple("v", "z")];
  const r = K.audit(a, b.reverse());
  assert.deepEqual(r.refs, a);
  assert.equal(r.summary.cycles, 0);
  assert.equal(r.summary.missing, 1);
  assert.equal(r.summary.reused, 2);
  assert.equal(r.summary.misdirected, null);
});
test("duplicate IDs stop before resolving, duplicate DOIs block an ambiguous handoff", () => {
  assert.throws(() => K.audit(original, [...original, original[0]]), { code: "repeated" });
  refusal((a, b) => b.push({ ...b[2], id: "second", DOI: "doi:10.0000/TIDE.WIND" }), "multiple");
  refusal((a) => {
    a[1].DOI = a[0].DOI;
  }, "aliases");
});
test("an uncited alias does not block a manuscript that uses just one old ID", () => {
  const old = [simple("a"), simple("b", "a")];
  assert.equal(K.audit(old, [simple("x", "a")]).summary.review, 2);
  assert.deepEqual(K.audit(old, [simple("x", "a")], doc("b")).refs, [simple("b", "a")]);
});
test("missing evidence stops the whole export even when a title is identical", () => {
  refusal((a, b) => b.pop(), "notFound");
  refusal((a) => a.pop(), "notInOld");
  refusal((a) => {
    delete a[0].DOI;
  }, "oldDOI");
  refusal((a, b) => {
    b[2].DOI = "10.0000/wrong";
  }, "notFound");
  refusal((a, b) => {
    b[2].doi = b[2].DOI;
  }, "notFound");
});
test("a reused DOI with a changed title, type, creator or year needs review", () => {
  refusal((a, b) => {
    b[2].title = "New study";
  }, "title");
  refusal((a, b) => {
    b[2].type = "book";
  }, "type");
  refusal((a, b) => {
    b[2].author[0].family = "Avery";
  }, "creator");
  refusal((a, b) => {
    b[2].issued = { "date-parts": [[1992]] };
  }, "year");
});
test("malformed dates, nested text, unexpected name fields, invalid types fail closed", () => {
  for (const change of [
    { issued: { "date-parts": [[2023, 2, 29]] } },
    { issued: { "date-parts": [[2024, 0]] } },
    { author: [{ literal: "one", family: "two" }] },
    { author: [{ family: "Lin", private: "hidden" }] },
    { page: { bad: 1 } },
    { volume: 0.25 },
    { publisher: "\u202eissuer" },
  ])
    refusal((a, b) => Object.assign(b[2], change), "format");
  refusal((a, b) => {
    a[0].type = b[2].type = "journal-poster";
  }, "format");
});
test("unknown metadata is removed and the source records are not edited", () => {
  const [a, b, d] = demo();
  Object.assign(b[2], {
    note: "DO NOT COPY",
    URL: "https://example.invalid/",
    file: "private.pdf",
    abstract: "PERSONAL",
    custom: { x: 1 },
  });
  const snapshot = copy([a, b, d]);
  const result = K.audit(a, b, d);
  for (const output of [
    K.bibliography(result),
    JSON.stringify(K.details(result)),
    JSON.stringify(K.counts(result)),
  ])
    assert.doesNotMatch(output, /DO NOT COPY|PERSONAL|example.invalid|private\.pdf/);
  assert.equal(result.summary.omittedFields, 5);
  assert.deepEqual([a, b, d], snapshot);
  assert.doesNotMatch(JSON.stringify(K.counts(result)), /lin24|10\.0000|Wind sensors/);
});
test("Pandoc scope counts notes and cites in titles, skips code, links and citation demo text", () => {
  const d = doc("lit");
  d.meta.title = { t: "MetaInlines", c: [cite("top")] };
  d.meta.bibliography = { t: "MetaString", c: "ignored.json" };
  d.blocks.push(
    { t: "CodeBlock", c: [["", [], []], "[@fake]"] },
    { t: "Para", c: [{ t: "Note", c: [{ t: "Plain", c: [cite("note")] }] }] },
  );
  const s = K.documentKeys(d);
  assert.deepEqual([...s.found.keys()], ["top", "lit", "note"]);
  assert.equal(s.groups, 3);
  assert.equal(s.bibliography, true);
});
test("refuse wildcard or embedded references, empty documents and malformed ASTs", () => {
  for (const field of ["nocite", "references"])
    assert.throws(() => K.documentKeys({ ...doc("a"), meta: { [field]: {} } }), { code: "inline" });
  assert.throws(() => K.documentKeys(doc("*")), { code: "id" });
  assert.throws(() => K.documentKeys(doc()), { code: "empty" });
  const nested = doc("a");
  nested.blocks[0].c[0].c[0][0].citationPrefix.push(cite("b"));
  const processed = doc("a");
  processed.blocks.push({ t: "Div", c: [["refs", [], []], []] });
  for (const x of [
    [],
    { blocks: [] },
    null,
    { ...doc("a"), blocks: [{ t: "Cite", c: [] }] },
    nested,
    processed,
  ])
    assert.throws(() => K.documentKeys(x), { code: "document" });
});
test("validate UTF-8 and escaped duplicate fields, allow escaped quotes, punctuation and special IDs", () => {
  for (const text of [
    '{"id":1,"\\u0069d":2}',
    '{"d":{"a":1, "a":2}}',
    '"\\uD800"',
    "[1e400]",
    "1234567890123456789",
    "{not json",
    '["unterminated',
    "{}{}",
  ])
    assert.throws(() => K.parse(text), { code: "json" });
  assert.throws(() => K.decode(new Uint8Array([255, 255])), { code: "json" });
  assert.throws(() => K.parse("[".repeat(97) + "]".repeat(97)), { code: "limit" });
  assert.equal(K.parse('\uFEFF{"label":"\\\\\\"{}:✓"}').label, '\\"{}:✓');
  const safe = [simple("__proto__", "a"), simple("constructor", "b"), simple("toString", "c")];
  assert.deepEqual(K.audit(safe, safe).refs, safe);
});
test("refuse incorrect CSL shape and ambiguous keys, distinguish case-sensitive IDs", () => {
  for (const id of ["", 123, null, "a\u200bb", " @key", "x y", "a\u0000"]) {
    assert.throws(() => K.library([{ id }]), { code: "id" });
  }
  for (const input of [{}, [], null, "[]"]) assert.throws(() => K.library(input), { code: "csl" });
  assert.equal(K.library([simple("l", "one"), simple("L", "two")]).byKey.size, 2);
});
test("limits keep oversized libraries and excessive citations bounded", () => {
  assert.throws(() => K.library(new Array(20001).fill(null)), { code: "limit" });
  assert.throws(() => K.parse(" ".repeat(K.MAX_BYTES + 1)), { code: "limit" });
  const d = doc("a");
  d.blocks[0].c = new Array(50001).fill(cite("a"));
  assert.throws(() => K.documentKeys(d), { code: "limit" });
});
test("every permutation of six IDs is restored in the original key space", () => {
  function* orders(a) {
    if (!a.length) {
      yield [];
      return;
    }
    for (const x of a) for (const tail of orders(a.filter((y) => y !== x))) yield [x, ...tail];
  }
  const items = Array.from("abcdef", (x) => simple(x));
  let n = 0;
  for (const order of orders(items)) {
    const next = order.map((r, i) => ({ ...r, id: items[i].id }));
    const r = K.audit(items, next);
    assert.deepEqual(r.refs, items);
    assert.equal(r.summary.reused, order.filter((x, i) => x !== items[i]).length);
    assert.equal(r.summary.cycleKeys, r.summary.reused);
    assert.equal(K.audit(items, r.refs).summary.status, "clear");
    n++;
  }
  assert.equal(n, 720);
});

test("Pandoc IDs take precedence over manager aliases, kept aliases agree with restored IDs", () => {
  const a = [{ ...simple("key"), "citation-key": "drift", issued: { "date-parts": [[2023, 1]] } }];
  const b = [
    { ...simple("new", "key"), "citation-key": "stale", issued: { "date-parts": [["2023", "01"]] } },
  ];
  const r = K.audit(a, b, doc("key"));
  assert.equal(r.refs[0].id, "key");
  assert.equal(r.refs[0]["citation-key"], "key");
  assert.equal(r.summary.alignedAliases, 1);
  assert.equal(r.summary.omittedFields, 0);
  assert.equal(r.summary.metadataEdits, 0);
  assert.deepEqual(r.refs[0].issued, a[0].issued);
  assert.equal(K.audit(a, b, doc("drift")).rows[0].issue, "notInOld");
});
function cli(...args) {
  return spawnSync(process.execPath, ["keys.cjs", ...args], {
    encoding: "utf8",
    cwd: __dirname,
    timeout: 12000,
  });
}
const files = [
  "examples/keys/original.json",
  "examples/keys/updated.json",
  "--document",
  "examples/keys/manuscript.json",
];
test("a check fails before relinking and passes on the exported key space", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "papertrail-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dest = path.join(dir, "relinked.json");
  const result = cli(...files, "--out", dest, "--check", "--counts");
  assert.equal(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout), read("counts"));
  assert.equal(result.stderr, "");
  const refreshed = cli(files[0], dest, ...files.slice(2), "--check", "--details");
  assert.equal(refreshed.status, 0);
  const data = JSON.parse(refreshed.stdout);
  assert.equal(data.summary.sameDOI, 4);
  assert.equal(data.rows[0].match.id, "lin24a");
  const before = fs.readFileSync(dest);
  assert.equal(cli(...files, "--out", dest).status, 2);
  assert.deepEqual(fs.readFileSync(dest), before);
  if (process.platform !== "win32") assert.equal(fs.statSync(dest).mode & 0o077, 0);
});
test("unverifiable records prevent even a partial new file", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "papertrail-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const old = path.join(dir, "old.json"),
    dest = path.join(dir, "candidate.json");
  fs.writeFileSync(old, JSON.stringify(original.slice(1)));
  const partial = cli(old, ...files.slice(1), "--out", dest, "--zh");
  assert.equal(partial.status, 1);
  assert.match(partial.stdout, /暂停导出/);
  assert.ok(!fs.existsSync(dest));
  assert.equal(cli(old, ...files.slice(1), "--check").status, 1);
});
test("malformed CLI requests and missing paths fail without printing private data", () => {
  for (const args of [
    [],
    [...files, "--counts", "--details"],
    [...files, "--out", "unused.md"],
    [...files, "--bad"],
    [...files, "--document", "x"],
    [...files, "--out"],
    ["private-branch-9832.json", "unknown.json"],
    [...files, "--check", "--check"],
  ]) {
    const proc = cli(...args);
    assert.equal(proc.status, 2);
    assert.equal(proc.stdout, "");
    assert.doesNotMatch(proc.stderr, /private-branch|unknown\.json|Error:|\.cjs:/);
  }
  assert.equal(cli("--help").status, 0);
});
test("an existing PaperTrail selection can be linked from its earlier local key", () => {
  const a = K.decode(fs.readFileSync(path.join(__dirname, "examples/bibliography/saved-csl.json")));
  const b = [{ ...a[0], id: "doi-2c77b88d27d907ff053e" }];
  const r = K.audit(a, b);
  assert.equal(r.summary.missing, 1);
  assert.equal(r.summary.relinked, 1);
  assert.equal(r.refs[0].id, "local-bibliography-key");
  assert.equal(r.refs[0].DOI, a[0].DOI);
});

test("nearby words stay in local context and never enter review files", () => {
  const [a, b, d] = demo();
  const docWithText = JSON.parse(JSON.stringify(d).replace("Wind", "Unshared-text"));
  const report = K.audit(a, b, docWithText);
  assert.equal(report.context.get(1).before, "Unshared-text sensors stayed on the pier");
  assert.equal(report.context.get(4).before, "Compare the instruments");
  assert.equal(report.context.get(5).before, "The clock was checked separately");
  assert.doesNotMatch(
    JSON.stringify([K.counts(report), K.details(report), K.bibliography(report)]),
    /Unshared-text/,
  );
});
test("a prose window does not expose link destinations, code or raw tags", () => {
  const d = doc("one");
  d.blocks[0].c.unshift(
    {
      t: "Link",
      c: [["", [], []], [{ t: "Str", c: "label" }], ["https://example.invalid/private", ""]],
    },
    { t: "Space" },
    { t: "RawInline", c: ["html", "<script>private</script>"] },
    { t: "Code", c: [["", [], []], "private"] },
  );
  d.blocks[0].c.push({ t: "Space" }, { t: "Str", c: "nearby." });
  const snippet = K.documentKeys(d).context.get(1);
  assert.match(snippet.before, /label/);
  assert.equal(snippet.after, "nearby");
  assert.doesNotMatch(JSON.stringify(snippet), /script|private/);
});
test("no implicit converter for non-JSON formats", () => {
  const result = cli(files[0], files[1], "--document", "examples/keys/manuscript.md");
  assert.equal(result.status, 2);
  assert.match(result.stderr, /JSON/);
});
test("the single-file app is current and its script and style are pinned", () => {
  const page = require("./build.cjs")();
  const crypto = require("node:crypto");
  assert.equal(
    page,
    fs.readFileSync(path.join(__dirname, "index.html"), "utf8").replaceAll("\r\n", "\n"),
  );
  for (const tag of ["script", "style"]) {
    const blocks = [...page.matchAll(new RegExp("<" + tag + ">([\\s\\S]+?)</" + tag + ">", "g"))];
    assert.equal(blocks.length, 1);
    const hash = crypto.createHash("sha256").update(blocks[0][1]).digest("base64");
    assert.ok(page.includes(tag + "-src 'sha256-" + hash + "'"));
  }
  assert.match(page, /connect-src 'none'/);
  assert.doesNotMatch(page, /src=(?:["']https?:|["']\/\/)/);
});
