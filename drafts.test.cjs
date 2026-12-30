"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const D = require("./src/drafts.js");
const K = require("./src/keys.js");
const read = (name) => K.decode(fs.readFileSync(path.join(__dirname, "examples", name + ".json")));
const sample = (name) => read("drafts/" + name);
const lib = read("keys/original"),
  updated = read("keys/updated");
const before = sample("before"),
  after = sample("after");
const ids = lib.map((x) => x.id);
const str = (c) => ({ t: "Str", c });
const doc = (blocks) => ({ "pandoc-api-version": [1, 23, 1], meta: {}, blocks });
const cite = (...items) => ({
  t: "Cite",
  c: [
    items.map((x) => ({
      citationId: ids[x],
      citationMode: { t: "NormalCitation" },
      citationPrefix: [],
      citationSuffix: [],
      citationNoteNum: 1,
      citationHash: 0,
    })),
    [str("fallback")],
  ],
});
const para = (...c) => ({ t: "Para", c });
const copies = (arr) => doc(arr.map((i) => para(str("The same claim"), cite(i))));
const check = (s, low, high) =>
  assert.deepEqual([s.summary.minimum, s.summary.maximum], [low, high]);
const errorCode = (code) => (e) => e.code === code && !!e.zh;

for (const suffix of ["", "-zh"]) {
  test("Two citations move even though every DOI count stays constant " + (suffix || "en"), () => {
    const r = D.compare(sample("before" + suffix), sample("after" + suffix), lib);
    check(r, 2, 2);
    assert.equal(r.summary.sameUses, true);
    assert.equal(r.summary.paired, 4);
    assert.equal(r.summary.review, true);
    assert.deepEqual(
      r.min.map((x) => x.status),
      ["source", "source", "same", "same"],
    );
    assert.equal(r.min[0].a.sites[0].items[0].ref.doi, "10.0000/tide.wind");
    assert.equal(r.min[0].b.sites[0].items[0].ref.doi, "10.0000/tide.waves");
    assert.deepEqual(r.min, r.max);
  });
  test("Move paragraphs and rename keys without changing assignments " + (suffix || "en"), () => {
    const r = D.compare(sample("before" + suffix), sample("rekeyed" + suffix), lib, updated);
    check(r, 0, 0);
    assert.equal(r.summary.review, false);
    assert.deepEqual(
      r.min.map((x) => x.b.number),
      [4, 2, 1, 3],
    );
    assert.deepEqual(
      r.min.map((x) => x.status),
      ["renamed", "renamed", "renamed", "same"],
    );
  });
}
test("Identical Markdown and different libraries can move the source", () => {
  const r = D.compare(before, before, lib, updated);
  check(r, 3, 3);
  assert.equal(r.summary.sameUses, true);
});
test("Three repeated claims need a range. A confirmed correspondence narrows it", () => {
  const r = D.compare(sample("copies"), sample("revised"), lib);
  check(r, 1, 3);
  assert.equal(r.summary.sameUses, false);
  const m = D.match(r, [[1, 1]]);
  check(m, 1, 1);
  assert.equal(m.summary.uncertainGroups, 1);
  assert(m.min[0].fixed && m.max[0].fixed);
  check(D.match(m, []), 1, 3);
  check(D.match(r, [[3, 1]]), 3, 3);
  assert.equal(
    D.match(r, [
      [1, 1],
      [2, 2],
    ]).summary.uncertainGroups,
    0,
  );
  check(r, 1, 3);
});
test("Even an exact zero can hide uncertainty about which occurrence is which", () => {
  const r = D.compare(copies([1, 1]), copies([1, 1]), lib);
  check(r, 0, 0);
  assert(r.summary.review);
  assert(!D.match(r, [[2, 1]]).summary.review);
});
test("Constraints are one-to-one and only use complete matching anchors", () => {
  const r = D.compare(sample("copies"), sample("revised"), lib);
  for (const pairs of [
    false,
    [[0, 1]],
    [[1, 2.5]],
    [[4, 2]],
    [[1, 1, 1]],
    [
      [1, 1],
      [2, 1],
    ],
    [
      [1, 2],
      [1, 3],
    ],
    [["1", 2]],
  ]) {
    assert.throws(() => D.match(r, pairs), errorCode("pin"));
  }
  assert.throws(() => D.match(D.compare(before, after, lib), [[1, 2]]), errorCode("pin"));
});
test("Each hole has an ordered list of sources", () => {
  const a = doc([para(cite(0, 1), str("then"), cite(2))]);
  const b = doc([para(cite(1, 0), str("then"), cite(2))]);
  const c = doc([para(cite(0), str("then"), cite(1, 2))]);
  for (const v of [b, c]) {
    const r = D.compare(a, v, lib);
    check(r, 1, 1);
    assert(r.summary.sameUses);
    assert.equal(r.summary.before.sites, 2);
    assert.equal(r.summary.before.uses, 3);
  }
});
test("Different locators, prefixes, modes, and source plus locator", () => {
  for (const patch of [
    { citationSuffix: [str("p. 2")] },
    { citationPrefix: [str("see")] },
    { citationMode: { t: "SuppressAuthor" } },
    { citationId: ids[0], citationSuffix: [str("!")] },
  ]) {
    const b = copies([1]);
    Object.assign(b.blocks[0].c[1].c[0][0], patch);
    const r = D.compare(copies([1]), b, lib);
    check(r, 1, 1);
    assert.equal(r.min[0].status, patch.citationId ? "both" : "format");
  }
});
test("Generated fallback, note number, hash and JSON object order are ignored", () => {
  const a = copies([1]),
    b = copies([1]);
  const node = b.blocks[0].c[1];
  node.c[1] = [str("a different rendering")];
  Object.assign(node.c[0][0], { citationNoteNum: 19, citationHash: 88 });
  a.blocks[0].c[1].c[0][0].citationSuffix = [{ t: "Str", c: "X" }];
  node.c[0][0].citationSuffix = [{ c: "X", t: "Str" }];
  b.blocks[0] = { c: [{ c: "The same claim", t: "Str" }, node], t: "Para" };
  assert(!D.compare(a, b, lib).summary.review);
});
test("Soft wrap is a space. Other inline content still matters", () => {
  const a = doc([para(str("one"), { t: "Space" }, str("two"), cite(0))]);
  const b = structuredClone(a);
  b.blocks[0].c[1].t = "SoftBreak";
  assert(!D.compare(a, b, lib).summary.review);
  for (const change of [
    (p) => (p.c[1].t = "LineBreak"),
    (p) => p.c.push(str(".")),
    (p) => (p.c[2] = { t: "Emph", c: [p.c[2]] }),
    (p) => p.c.reverse(),
    (p) => (p.t = "Plain"),
    (p) => (p.c[0] = { t: "Code", c: [["", [], []], "one"] }),
  ]) {
    const c = structuredClone(a);
    change(c.blocks[0]);
    const s = D.compare(a, c, lib).summary;
    assert.deepEqual([s.paired, s.extraBefore, s.extraAfter, s.review], [0, 1, 1, true]);
  }
});
test("Nested notes have independent text. Metadata fields stay separate", () => {
  const a = doc([para(str("wind"), { t: "Note", c: [para(str("waves"), cite(1))] }, cite(0))]);
  a.meta.title = { t: "MetaInlines", c: [str("waves"), cite(2)] };
  a.meta.subtitle = { t: "MetaInlines", c: [str("waves"), cite(1)] };
  const b = structuredClone(a);
  b.blocks[0].c[1].c[0].c[1] = cite(3);
  [b.meta.title, b.meta.subtitle] = [b.meta.subtitle, b.meta.title];
  const r = D.compare(a, b, lib);
  check(r, 3, 3);
  assert.equal(r.summary.paired, 4);
  assert.deepEqual(
    r.min.map((x) => x.status),
    ["source", "source", "source", "same"],
  );
});
test("Quarantine only the anchor with a missing key or ambiguous DOI", () => {
  const a = doc([para(str("one"), cite(0)), para(str("one"), cite(1)), para(str("two"), cite(2))]);
  for (const [change, reason] of [
    [(l) => l.shift(), "missing"],
    [(l) => delete l[0].DOI, "doi"],
    [(l) => l.push({ ...l[0], id: "second-key" }), "multiple"],
    [(l) => (l[0].doi = l[0].DOI), "doi"],
  ]) {
    const altered = structuredClone(lib);
    change(altered);
    const r = D.compare(a, a, lib, altered);
    assert.equal(r.summary.sameUses, null);
    assert.deepEqual(
      [
        r.summary.paired,
        r.summary.unresolvedBefore,
        r.summary.unresolvedAfter,
        r.summary.after.unknown,
      ],
      [1, 2, 2, 1],
    );
    assert.equal(r.min.filter((x) => x.status === "unresolved").length, 4);
    assert.equal(r.right.refs[0].problem, reason);
    assert.throws(() => D.match(r, [[2, 2]]), errorCode("pin"));
  }
});
test("Empty drafts and one-sided additions never earn a clean verdict", () => {
  for (const [a, b, n, m] of [
    [doc([]), doc([]), 0, 0],
    [before, doc([]), 4, 0],
    [doc([]), after, 0, 4],
  ]) {
    const r = D.compare(a, b, lib);
    assert(r.summary.review);
    assert.deepEqual([r.summary.paired, r.summary.extraBefore, r.summary.extraAfter], [0, n, m]);
  }
});
test("Unsupported structures fail closed", () => {
  assert.throws(() => D.compare(doc([cite(1)]), before, lib), errorCode("scope"));
  assert.throws(
    () => D.compare({ ...before, meta: { nocite: true } }, before, lib),
    errorCode("inline"),
  );
  assert.throws(
    () => D.compare(doc([para({ t: "Cite", c: [[], []] })]), before, lib),
    errorCode("document"),
  );
  assert.throws(
    () => D.compare(doc([para({ t: "Div", c: [["refs"], []] })]), before, lib),
    errorCode("document"),
  );
  assert.throws(
    () => D.compare(doc([para({ t: "Cite", c: [cite(1).c[0], [cite(0)]] })]), before, lib),
    errorCode("document"),
  );
});
test("Reports disclose no manuscript words or titles, including private detail", () => {
  const b = structuredClone(before);
  b.blocks[1].c.at(-2).c[0][0].citationPrefix = [str("sample-private-prefix")];
  const r = D.compare(before, b, lib);
  const counts = JSON.stringify(D.counts(r)),
    details = JSON.stringify(D.details(r));
  assert.doesNotMatch(counts, /lin24a|reed21|0000|wind|sample-private|protocol/i);
  assert.doesNotMatch(details, /sample-private|wind sensors|sampled|timed the waves/i);
  assert.match(details, /lin24a/);
  assert.match(details, /10\.0000\/tide\.wind/);
});

test("All injections give exactly the advertised endpoints, including rectangular cases and fixed pairs", () => {
  let seed = 41132;
  const random = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * n);
  };
  const make = () => Array.from({ length: random(8) }, () => random(4));
  for (let trial = 0; trial < 450; trial++) {
    const a = make(),
      b = make();
    const pins =
      a.length && b.length && trial % 2 ? [[1 + random(a.length), 1 + random(b.length)]] : [];
    const r = D.match(D.compare(copies(a), copies(b), lib), pins);
    const small = a.filter((_, i) => !pins.some(([x]) => i + 1 === x)),
      big = b.filter((_, j) => !pins.some(([, y]) => j + 1 === y));
    let lo = Infinity,
      hi = -1;
    const [s, l] = small.length <= big.length ? [small, big] : [big, small];
    function visit(i, used, cost) {
      if (i === s.length) {
        lo = Math.min(lo, cost);
        hi = Math.max(hi, cost);
        return;
      }
      for (let j = 0; j < l.length; j++)
        if (!(used & (1 << j))) visit(i + 1, used | (1 << j), cost + Number(s[i] !== l[j]));
    }
    visit(0, 0, pins.filter(([i, j]) => a[i - 1] !== b[j - 1]).length);
    check(r, lo, hi);
    for (const [list, n] of [
      [r.min, lo],
      [r.max, hi],
    ]) {
      assert.equal(list.length, Math.max(a.length, b.length));
      for (const [side, arr] of [
        ["a", a],
        ["b", b],
      ]) {
        assert.deepEqual(
          list
            .filter((x) => x[side])
            .map((x) => x[side].number)
            .sort((x, y) => x - y),
          arr.map((_, i) => i + 1),
        );
      }
      for (const [i, j] of pins)
        assert(list.some((x) => x.a?.number === i && x.b?.number === j && x.fixed));
      assert.equal(
        list.filter((x) => x.a && x.b && a[x.a.number - 1] !== b[x.b.number - 1]).length,
        n,
      );
    }
  }
});
test("The published summary can be reproduced from both languages", () => {
  for (const lang of ["", "-zh"]) {
    const r = D.compare(sample("before" + lang), sample("after" + lang), lib);
    assert.deepEqual(D.counts(r), sample("counts"));
  }
});
test("Thousands of identical claims need no all-pairs assignment matrix", () => {
  const rows = Array.from({ length: 5000 }, (_, i) => (i < 4100 ? 0 : 1));
  const r = D.compare(copies(rows), copies(rows.reverse()), lib);
  check(r, 0, 1800);
  assert.equal(r.max.length, 5000);
  assert.equal(r.min.length, 5000);
});

const cli = (...args) =>
  spawnSync(process.execPath, [path.join(__dirname, "drafts.cjs"), ...args], {
    encoding: "utf8",
    cwd: __dirname,
    timeout: 20000,
  });
const names = [
  "examples/drafts/before.json",
  "examples/drafts/after.json",
  "examples/keys/original.json",
];
test("CLI hides private words by default. Checks distinguish review and clean runs", () => {
  const r = cli(...names, "--check", "--zh");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /2 段/);
  assert.doesNotMatch(r.stdout, /lin24a|tide|wind|0000/);
  assert.equal(r.stderr, "");
  const s = cli(
    names[0],
    "examples/drafts/rekeyed.json",
    names[2],
    "examples/keys/updated.json",
    "--check",
    "--counts",
  );
  assert.equal(s.status, 0);
  assert.equal(JSON.parse(s.stdout).review, false);
  assert.deepEqual(
    JSON.parse(cli(...names, "--counts").stdout),
    D.counts(D.compare(before, after, lib)),
  );
  assert.equal(cli("--help").status, 0);
});
test("CLI can replay confirmed pairs. JSON omits text and notes even for local review", () => {
  const r = cli(
    "examples/drafts/copies.json",
    "examples/drafts/revised.json",
    names[2],
    "--details",
    "--pair",
    "1=1",
    "--pair",
    "3=2",
  );
  assert.equal(r.status, 0);
  const report = JSON.parse(r.stdout);
  assert.deepEqual(report.pins, [
    [1, 1],
    [3, 2],
  ]);
  assert.deepEqual(
    [report.minimum, report.maximum, report.pinned, report.uncertainGroups],
    [1, 1, 2, 0],
  );
  assert.match(r.stdout, /lin24a/);
  assert.doesNotMatch(r.stdout, /protocol|wind sensors/);
});
test("Invalid options, unreadable files, impossible pins and ambiguous formatting fail safely", () => {
  const { parse } = require("./drafts.cjs");
  for (const args of [
    ["--unknown"],
    [...names, "--counts", "--details"],
    [...names, "--zh", "--zh"],
    [...names, "--pair", "0=1"],
    [...names, "--pair"],
    [...names, "--out", "input.json"],
    [...names, "four", "five"],
  ])
    assert.throws(() => parse(args), /Invalid arguments/);
  assert.deepEqual(parse(["--", "--zh", "x", "y"]).names, ["--zh", "x", "y"]);
  for (const args of [
    [...names, "--pair", "1=2"],
    ["sample-private-missing.json", names[1], names[2]],
    ["examples/drafts/before.md", names[1], names[2]],
  ]) {
    const r = cli(...args, "--zh");
    assert.equal(r.status, 2);
    assert.equal(r.stdout, "");
    assert.doesNotMatch(r.stderr, /sample-private|drafts\.test|wind/);
  }
});
