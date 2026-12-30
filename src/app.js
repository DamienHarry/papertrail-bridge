"use strict";

// Save the pristine application before binding any controls or reading files.
// The app copy contains only the built-in tide station records.
const appCopy = "<!doctype html>\n" + document.documentElement.outerHTML + "\n";
const K = globalThis.PaperKeys;
const $ = (id) => document.getElementById(id);
const el = (tag, cls = "", text = "") => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  node.textContent = text;
  return node;
};
const originals = [...document.querySelectorAll("[data-zh]")].map((n) => [n, n.textContent]);
const hash = location.hash;
let zh =
  hash.endsWith("-zh") ||
  hash === "#zh" ||
  (!hash && navigator.language.toLowerCase().startsWith("zh"));
const t = (a, b) => (zh ? b : a);
const size = 6;
let report,
  mode = "sample",
  preview = false,
  selected = "",
  page = 0,
  shown = [],
  criteria = [],
  runID = 0,
  frame = 0;
let index = [],
  contextKey = "",
  contextIndex = 0,
  showWords = false;
const words = {
  notInOld: [
    "This ID is absent from the original library. Check the original export.",
    "原文献库没有这个引用键，请确认原始导出文件。",
  ],
  oldDOI: [
    "The old record needs a single supported DOI in the DOI field.",
    "请在旧记录的 DOI 字段中提供唯一且受支持的 DOI。",
  ],
  aliases: [
    "Multiple selected IDs share the same old DOI. Check for aliases before merging.",
    "选中的多个旧键拥有相同 DOI。请先核对别名和重复项。",
  ],
  notFound: [
    "No updated record has the original DOI. Look for a missing or malformed entry.",
    "在更新库中找不到原 DOI。请检查是否漏掉记录或格式不符。",
  ],
  multiple: [
    "Several new records share the original DOI. Reconcile them in the updated library.",
    "更新后的多个记录拥有同一个原 DOI。请在更新库中处理重复项。",
  ],
  title: [
    "The DOI matches but the title differs or is absent. Check both records.",
    "DOI 一致，标题不同或有缺失。请核对两份记录。",
  ],
  type: [
    "The item type changed. Verify the edition before relinking.",
    "文献类型有变化，请先确认版本。",
  ],
  format: [
    "A name, date, type or other field is outside the supported CSL subset.",
    "姓名、日期、类型或其他字段格式不受支持。",
  ],
  creator: [
    "The author, editor or translator list changed. Verify the credits first.",
    "作者、编辑或译者信息变化，请先核对署名。",
  ],
  year: [
    "The publication year changed. Check the edition and year.",
    "出版年份改变，请确认版本和年份。",
  ],
};
const labels = {
  reused: ["Other DOI", "不同 DOI"],
  missing: ["Missing", "缺失"],
  sameDOI: ["Same DOI", "同一 DOI"],
  unknown: ["Unknown", "不明"],
};
function updateLocale() {
  document.documentElement.lang = t("en", "zh-CN");
  document.title = "PaperTrail Bridge · " + t("Citation key review", "核对引用键");
  for (const [node, text] of originals) node.textContent = t(text, node.dataset.zh);
  $("lang").textContent = t("中文", "English");
  $("search").placeholder = t("Key, title or DOI", "查找键、标题或 DOI");
}
function announce(s) {
  $("activity").textContent = s;
}
function save(name, type, body) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const link = el("a");
  link.download = name;
  link.href = url;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
  announce(t("Prepared ", "已准备 ") + name);
}
function reset() {
  page = 0;
  selected = "";
  $("search").value = "";
  $("filter").value = "all";
}
function load(next, kind) {
  report = next;
  mode = kind;
  contextKey = "";
  contextIndex = 0;
  showWords = kind !== "files";
  preview = false;
  $("more").open = false;
  reset();
  index = report.rows.map((row) => ({
    row,
    terms: [
      row.id,
      ...[row.old, row.current, row.match].flatMap((x) => (x ? [x.id, x.doi, x.item.title] : [])),
    ]
      .filter((x) => typeof x === "string" && x.length <= 4096)
      .join(" ")
      .normalize("NFC")
      .toLowerCase(),
  }));
  render(true);
}
function demo(conflict, focus = true) {
  runID++;
  const updated = JSON.parse(JSON.stringify(examples.updated));
  if (conflict) {
    updated.push({ ...updated[2], id: "lin24d" });
    updated[1].title = "Measuring sand drift after dark";
  }
  load(K.audit(examples.original, updated, examples.manuscript), conflict ? "conflict" : "sample");
  if (focus) $("title").focus();
}
function intro() {
  const s = report.summary;
  $("context").textContent =
    mode === "sample"
      ? t("Tide station · Sample", "潮汐站 · 示例")
      : mode === "conflict"
        ? t("Tide station · Conflict sample", "潮汐站 · 冲突示例")
        : s.scope === "document"
          ? t("Your files · Pandoc citations", "本地文件 · Pandoc 引用")
          : t("Your files · All original keys", "本地文件 · 全部旧键");
  const n = s.misdirected ?? s.reused;
  const first = el("strong", "", String(n));
  const doc = s.scope === "document";
  if (n) {
    const plural = n !== 1;
    const noun = doc
      ? t(plural ? " citations" : " citation", " 处引用")
      : t(plural ? " keys" : " key", " 个键");
    $("title").replaceChildren(
      first,
      noun,
      t(plural ? " point to different papers" : " points to a different paper", "换了出处"),
    );
  } else if (s.review) {
    $("title").replaceChildren(
      el("strong", "", String(s.review)),
      t(s.review === 1 ? " key needs review" : " keys need review", " 个键需要核对"),
    );
  } else if (s.relinked) {
    $("title").textContent = t("Original keys can be restored", "可以恢复原引用键");
  } else {
    $("title").textContent = t("Every checked DOI still matches", "核对的 DOI 均一致");
  }
  const used = doc
    ? t(
        s.citations +
          (s.citations === 1 ? " citation" : " citations") +
          " across " +
          s.keys +
          (s.keys === 1 ? " key. " : " keys. "),
        "共 " + s.citations + " 处引用，使用 " + s.keys + " 个键。",
      )
    : t(
        s.keys + (s.keys === 1 ? " original ID. " : " original IDs. "),
        "共 " + s.keys + " 个旧键。",
      );
  const action = s.missing
    ? t("Some keys no longer resolve.", "部分旧键已缺失。")
    : s.review
      ? t("Resolve the highlighted records before export.", "请先核对冲突记录。")
      : t("Every key still resolves.", "所有引用键都能找到文献。");
  $("lead").textContent = used + action;
  const area = $("health");
  area.replaceChildren();
  for (const [key, value, text] of [
    ["reused", s.reused, t("Reused keys", "指向改变")],
    ["missing", s.missing, t("Missing", "键已缺失")],
    ["issue", s.review, t("To review", "待核对")],
  ]) {
    const b = el("button", value ? "attention" : "");
    b.dataset.filter = key;
    const label = el("span", "", text);
    b.append(el("b", "", String(value)), label);
    b.setAttribute("aria-pressed", String($("filter").value === key));
    b.addEventListener("click", () => {
      $("filter").value = $("filter").value === key ? "all" : key;
      $("search").value = "";
      page = 0;
      filterRows(true);
      if (matchMedia("(max-width:924px)").matches) $("map").scrollIntoView({ block: "nearest" });
    });
    area.append(b);
  }
}
function refreshButtons() {
  for (const node of $("health").querySelectorAll("button"))
    node.setAttribute("aria-pressed", String($("filter").value === node.dataset.filter));
  $("raw").setAttribute("aria-pressed", String(!preview));
  $("preview").setAttribute("aria-pressed", String(preview));
  $("preview").disabled = !report.refs;
  $("save").disabled = !report.refs;
  $("rightLabel").textContent = preview
    ? t("Repaired library", "复原后的文献库")
    : t("Updated library", "更新后的文献库");
  $("legend").textContent = preview
    ? t(
        "Preview only. Each checked paper is back under its original key.",
        "仅预览。每篇核对过的论文都回到原来的键。",
      )
    : t(
        "Lines follow the same paper. Read straight across to check what an unchanged key now cites.",
        "连线追踪同一篇论文。横向看同一行，可对照原键在新库中引用了什么。",
      );
}
function filterRows(fresh = false) {
  const q = $("search").value.trim().normalize("NFC").toLowerCase();
  const scope = $("filter").value;
  criteria = index
    .filter(
      ({ row, terms }) =>
        (!q || terms.includes(q)) &&
        (scope === "all" ||
          row.status === scope ||
          (scope === "issue" && row.issue) ||
          (scope === "edits" && row.edits.length)),
    )
    .map((x) => x.row);
  page = Math.max(0, Math.min(page, Math.ceil(criteria.length / size) - 1));
  shown = criteria.slice(page * size, page * size + size);
  if (fresh || !shown.some((r) => r.id === selected)) {
    selected =
      (shown.find((r) => r.issue) || shown.find((r) => r.status !== "sameDOI") || shown[0])?.id ||
      "";
  }
  refreshButtons();
  chart();
  const range = criteria.length
    ? page * size + 1 + "–" + (page * size + shown.length) + " / " + criteria.length
    : "0";
  $("page").textContent = range;
  $("previous").disabled = page === 0;
  $("next").disabled = (page + 1) * size >= criteria.length;
  $("pager").hidden = criteria.length <= size;
  $("empty").hidden = !!shown.length;
  $("chart").hidden = !shown.length;
  announce(t("Matching keys ", "匹配的引用键 ") + range);
}
function cardTitle(item) {
  return item?.title
    ? item.item.title
    : item
      ? t("Title unavailable", "标题不可用")
      : t("No matching record", "没有相应记录");
}
function pair(row, active) {
  const left = row.id === selected;
  const dest = preview ? row.match : row.current;
  const right = active && !active.issue && (preview ? left : active.match.id === row.id);
  const changed = left && !preview && (row.status !== "sameDOI" || row.issue);
  const wrap = el("div", "pair");
  const entry = el("button", "entry");
  const book = el("div", "book" + (right ? " match" : changed ? " changed" : ""));
  entry.setAttribute("aria-pressed", String(left));
  entry.setAttribute("aria-controls", "proof");
  const meta = el("span", "keyline");
  meta.append(el("span", "key", row.id));
  const count =
    report.summary.citations !== null
      ? t(
          row.places.length + (row.places.length === 1 ? " use" : " uses"),
          row.places.length + " 处",
        )
      : t("Source", "原文献");
  meta.append(
    el("span", "mentions" + (row.issue ? " issue" : ""), row.issue ? t("Review", "需核对") : count),
  );
  entry.append(meta, el("span", "title", cardTitle(row.old)));
  entry.addEventListener("click", () => {
    selected = row.id;
    chart();
    const button = $("rows").querySelector('[aria-pressed="true"]');
    if (matchMedia("(max-width:924px)").matches) {
      $("proof").focus({ preventScroll: true });
      $("proof").scrollIntoView({ block: "nearest" });
    } else {
      button?.focus({ preventScroll: true });
    }
    announce(t("Selected ", "已选 ") + selected);
  });
  const next = el("span", "keyline");
  const label = preview
    ? t("Checked", "已核对")
    : row.issue
      ? t("Review", "需核对")
      : right && !left
        ? t("Same paper", "原论文")
        : t(...labels[row.status]);
  next.append(el("span", "key", row.id), el("span", "bookState", label));
  book.append(next, el("span", "title", cardTitle(dest)));
  wrap.append(entry, book);
  return wrap;
}
function chart() {
  const current = shown.find((row) => row.id === selected);
  $("rows").replaceChildren(...shown.map((row) => pair(row, current)));
  inspect(current);
  redraw();
}
function svg(tag, attributes) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}
function redraw() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(draw);
}
function draw() {
  const holder = $("links");
  holder.replaceChildren();
  const bbox = holder.getBoundingClientRect();
  if (!bbox.width || !bbox.height) return;
  const paths = svg("svg", {
    viewBox: "0 0 " + bbox.width + " " + bbox.height,
    "aria-hidden": "true",
  });
  const elements = [...$("rows").children];
  for (const row of [...shown].sort(
    (a, b) => Number(a.id === selected) - Number(b.id === selected),
  )) {
    if (row.issue) continue;
    const dest = shown.findIndex((x) => x.id === (preview ? row.id : row.match.id));
    if (dest < 0) continue;
    const left = elements[shown.indexOf(row)].firstElementChild.getBoundingClientRect();
    const right = elements[dest].lastElementChild.getBoundingClientRect();
    const x = left.right - bbox.left + 2,
      y = left.top - bbox.top + left.height / 2;
    const end = right.left - bbox.left - 2,
      target = right.top - bbox.top + right.height / 2;
    const dist = (end - x) * 0.58;
    const d =
      "M " +
      x +
      " " +
      y +
      " C " +
      (x + dist) +
      " " +
      y +
      " " +
      (end - dist) +
      " " +
      target +
      " " +
      end +
      " " +
      target;
    const cls = row.id === selected ? "selected" : y === target ? "quiet" : "other";
    paths.append(svg("path", { d, class: cls }));
    for (const [cx, cy] of [
      [x, y],
      [end, target],
    ])
      paths.append(svg("circle", { class: cls, cx, cy, r: cls === "selected" ? 4.5 : 3.8 }));
  }
  holder.append(paths);
}

function evidence(label, item, kind = "") {
  const box = el("section", "evidence " + kind);
  box.append(el("h3", "tiny", label), el("p", "", cardTitle(item)));
  if (item?.doi) box.append(el("code", "", item.doi));
  return box;
}
function localWords(row) {
  if (contextKey !== row.id) {
    contextIndex = 0;
    contextKey = row.id;
  }
  const groups = [...new Set(row.places)].filter((g) => {
    const item = report.context?.get(g);
    return item && (item.before || item.after);
  });
  if (!groups.length) return;
  const words = el("div", "words");
  $("detail").append(words);
  function show() {
    const group = groups[contextIndex];
    const bar = el("div", "bar");
    const title = el("span", "tiny", t("Group ", "引用组 ") + group);
    bar.append(title);
    const buttons = el("div", "buttons");
    const toggle = el(
      "button",
      "plain",
      showWords ? t("Hide words", "隐藏原文") : t("Show nearby words", "查看上下文"),
    );
    toggle.setAttribute("aria-expanded", String(showWords));
    toggle.addEventListener("click", () => {
      showWords = !showWords;
      show();
      words.querySelector("button").focus({ preventScroll: true });
    });
    buttons.append(toggle);
    if (showWords && groups.length > 1) {
      const jump = el("button", "plain", t("Next", "下一组"));
      jump.addEventListener("click", () => {
        contextIndex = (contextIndex + 1) % groups.length;
        show();
        words.querySelector("button:last-child").focus({ preventScroll: true });
        announce(t("Group ", "引用组 ") + groups[contextIndex]);
      });
      buttons.append(jump);
    }
    bar.append(buttons);
    words.replaceChildren(bar);
    if (showWords) {
      const ctx = report.context.get(group);
      const line = el("p", "excerpt");
      line.append(ctx.before + " ", el("mark", "", "@" + row.id), " " + ctx.after);
      words.append(line);
    }
  }
  show();
}
function inspect(row) {
  const panel = $("detail");
  panel.replaceChildren();
  if (!row) {
    $("focus").textContent = t("No key selected", "没有选中的键");
    panel.append(
      el(
        "p",
        "meta",
        t("Change the filter or search text to see records.", "请调整筛选或搜索内容。"),
      ),
    );
    return;
  }
  $("focus").textContent = row.id;
  const places = row.places.slice(0, 8).join(t(", ", "、")) + (row.places.length > 8 ? "…" : "");
  const msg = row.places.length
    ? t(
        (row.places.length === 1 ? "Citation group " : "Citation groups ") + places,
        "引用组 " + places,
      )
    : t("Original library key", "原文献库中的键");
  panel.append(el("p", "meta", msg), evidence(t("Original paper", "原来引用的论文"), row.old));
  const restored = preview && row.match;
  const diff = row.status !== "sameDOI";
  const now = restored ? t("After repair", "复原后") : t("Same key after update", "换库后沿用原键");
  panel.append(
    evidence(
      now,
      restored ? row.match : row.current,
      restored ? "right" : row.issue || diff ? "wrong" : "right",
    ),
  );
  const tip = el("div", "tip" + (row.issue ? " warning" : ""));
  if (row.issue) {
    tip.append(el("b", "", t("Review needed. ", "请核对。")), t(...words[row.issue]));
    if (row.alternatives > 1)
      tip.append(t(" Matches found: ", " 找到的记录数为 ") + row.alternatives);
    if (row.match && row.match.id !== row.id) {
      panel.append(evidence(t("Candidate · ", "候选键 · ") + row.match.id, row.match));
    }
  } else if (row.match.id !== row.id) {
    tip.append(
      t("The original paper now uses ", "原论文现在使用 "),
      el("b", "", row.match.id),
      t(". The separate library gives it back ", "。独立文献库将为这篇论文恢复 "),
      el("b", "", row.id),
      t(".", "。"),
    );
  } else {
    tip.append(
      el("b", "", t("Key and DOI agree. ", "引用键与 DOI 一致。")),
      t("No reassignment needed.", "无需复原这个键。"),
    );
  }
  panel.append(tip);
  localWords(row);
  if (row.edits.length)
    panel.append(
      el("p", "extra", t("Metadata edits · ", "书目字段变化 · ") + row.edits.join(", ")),
    );
  if (report.summary.scope === "document" && row.places.length > 8) {
    panel.append(el("p", "extra", t("Total occurrences · ", "总出现次数 · ") + row.places.length));
  }
}
function outcome() {
  const s = report.summary;
  $("result").textContent = s.review
    ? t("Review needed before export", "导出之前需要核对")
    : s.relinked
      ? t("Restore the original keys", "复原原稿中的引用键")
      : t("Bibliography ready for review", "文献库已准备好");
  $("outcome").textContent = s.review
    ? t(
        "Check conflicting records, then import the files again.",
        "核对冲突记录后，请重新导入文件。",
      )
    : t(
        "Save " +
          s.keys +
          (s.keys === 1 ? " record" : " records") +
          " in a separate CSL file. Your manuscript stays unchanged.",
        "用 " + s.keys + " 条记录生成独立的 CSL 文件，原稿保持不变。",
      );
  const list = $("cycles");
  const fmt = (n) => n.toLocaleString(zh ? "zh-CN" : "en-US");
  list.replaceChildren(
    el(
      "p",
      "",
      t(
        "Old ID → new ID for the same paper. Complete cycles in this selection: ",
        "同一论文的旧键 → 新键。选取范围内完整的循环共有 ",
      ) +
        fmt(s.cycles) +
        t(".", " 组。"),
    ),
  );
  for (const c of report.cycles.slice(0, 12)) {
    const trail = c
      .slice(0, 12)
      .concat(c.length > 12 ? "…" : c[0])
      .join(" → ");
    list.append(el("code", "", trail));
  }
  if (s.cycles > 12)
    list.append(el("p", "", t("Showing the first 12 cycles.", "仅展示前 12 组循环。")));
  list.append(
    el(
      "p",
      "",
      t(
        fmt(s.metadataEdits) +
          " matched records have field changes. " +
          fmt(s.alignedAliases) +
          " manager aliases aligned with CSL IDs. " +
          fmt(s.omittedFields) +
          " extra fields omitted.",
        fmt(s.metadataEdits) +
          " 条匹配记录的书目字段有变化，" +
          fmt(s.alignedAliases) +
          " 个别名将与 CSL 引用键对齐，略去 " +
          fmt(s.omittedFields) +
          " 个额外字段。",
      ),
    ),
  );
  list.append(
    el(
      "p",
      "",
      t(
        "Counts refer to the original comparison. A DOI match cannot verify a claim.",
        "统计基于复原前的比较。即使 DOI 匹配，也不能证明论点正确。",
      ),
    ),
  );
}
function render(fresh = false) {
  intro();
  filterRows(fresh);
  outcome();
}
function selectedFiles() {
  return ["old", "updated", "doc"].map((k) => $(k).files?.[0]);
}
const tooBig = (t) => t && t.size > K.MAX_BYTES;
function invalidate() {
  runID++;
  $("run").disabled = false;
  $("fileError").textContent = "";
  $("unpick").hidden = !$("doc").files.length;
}
async function compare() {
  const [a, b, doc] = selectedFiles();
  if (!a || !b) {
    $("fileError").textContent = t(
      "Select both CSL JSON libraries first.",
      "请先选择原文献库和更新后的文献库。",
    );
    return;
  }
  if ([a, b, doc].some(tooBig)) {
    $("fileError").textContent = t(
      "Each input must be at most 16 MiB.",
      "单个文件不能超过 16 MiB。",
    );
    return;
  }
  const job = ++runID;
  $("run").disabled = true;
  $("fileError").textContent = t("Reading files…", "正在读取文件…");
  const values = [];
  let stage = 0;
  try {
    for (const f of [a, b, doc]) {
      stage++;
      if (!f) continue;
      const bytes = await f.arrayBuffer();
      if (job !== runID || !$("files").open) return;
      const value = K.decode(bytes);
      if (stage < 3) K.library(value);
      values.push(value);
    }
    stage = doc ? 3 : 0;
    const audit = K.audit(...values);
    if (job !== runID || !$("files").open) return;
    $("files").close();
    load(audit, "files");
    $("title").focus();
  } catch (e) {
    if (job !== runID || !$("files").open) return;
    const label = [
      "",
      t("Original", "原文献库"),
      t("Updated", "更新后的文献库"),
      t("Document", "稿件"),
    ][stage];
    $("fileError").textContent =
      (label ? label + " · " : "") +
      (e.zh
        ? t(e.message, e.zh)
        : t(
            "Could not read this file. Check the export and try again.",
            "无法读取文件。请检查导出内容并重试。",
          ));
  } finally {
    if (job === runID) $("run").disabled = false;
  }
}
$("lang").addEventListener("click", () => {
  zh = !zh;
  updateLocale();
  if ($("draftView").hidden) render();
});
$("preview").addEventListener("click", () => {
  if (report.refs) {
    preview = true;
    filterRows();
    announce(t("Showing the repair preview.", "正在预览复原结果。"));
  }
});
$("raw").addEventListener("click", () => {
  preview = false;
  filterRows();
  announce(t("Showing the updated library.", "正在显示更新后的文献库。"));
});
$("search").addEventListener("input", () => {
  page = 0;
  filterRows(true);
});
$("filter").addEventListener("change", () => {
  page = 0;
  filterRows(true);
});
$("previous").addEventListener("click", () => {
  page--;
  filterRows(true);
});
$("next").addEventListener("click", () => {
  page++;
  filterRows(true);
});
$("clear").addEventListener("click", () => {
  reset();
  filterRows(true);
  $("search").focus();
});
$("back").addEventListener("click", () =>
  ($("rows").querySelector('[aria-pressed="true"]') || $("search")).focus(),
);
$("sample").addEventListener("click", () => demo(false));
$("problem").addEventListener("click", () => demo(true));
$("trySample").addEventListener("click", () => {
  $("help").close();
  demo(false);
});
$("tryConflict").addEventListener("click", () => {
  $("help").close();
  demo(true);
});
for (const btn of document.querySelectorAll(".close"))
  btn.addEventListener("click", () => btn.closest("dialog").close());
$("guide").addEventListener("click", () =>
  ($("draftView").hidden ? $("help") : $("dHelp")).showModal(),
);
$("open").addEventListener("click", () => {
  if (!$("draftView").hidden) return;
  invalidate();
  $("files").showModal();
});
$("unpick").addEventListener("click", () => {
  $("doc").value = "";
  invalidate();
  $("doc").focus();
});
for (const id of ["old", "updated", "doc"]) $(id).addEventListener("change", invalidate);
$("files").addEventListener("close", () => {
  runID++;
  for (const id of ["old", "updated", "doc"]) $(id).value = "";
  invalidate();
});
$("run").addEventListener("click", compare);
$("stats").addEventListener("click", () =>
  save(
    "papertrail-counts.json",
    "application/json",
    JSON.stringify(K.counts(report), null, 2) + "\n",
  ),
);
$("offline").addEventListener("click", () =>
  save("papertrail-bridge.html", "text/html;charset=utf-8", appCopy),
);
$("save").addEventListener("click", () => {
  if (!report.refs) return;
  const s = report.summary;
  $("explain").textContent = t(
    s.keys +
      " records · " +
      s.relinked +
      " IDs restored · " +
      s.metadataEdits +
      " updated records · " +
      s.alignedAliases +
      " aliases aligned · " +
      s.omittedFields +
      " fields omitted.",
    s.keys +
      " 条记录，复原 " +
      s.relinked +
      " 个引用键。" +
      s.metadataEdits +
      " 条书目信息有变化，对齐 " +
      s.alignedAliases +
      " 个别名，略去 " +
      s.omittedFields +
      " 个字段。",
  );
  $("scopeWarning").textContent = s.bibliography
    ? t(
        "Your document already specifies a bibliography. Replace that setting. Do not append a second file.",
        "检测到稿件已有文献库设置。请替换这项设置，避免同时加载两份库。",
      )
    : s.scope === "document"
      ? t(
          "Only the keys used in this document will be saved, including keys outside the current filter.",
          "仅保存稿件实际使用的键，包含筛选后未显示的键。",
        )
      : t(
          "This includes all original keys, even those hidden by the current filter.",
          "会保存所有旧键，也包含筛选后未显示的键。",
        );
  $("export").showModal();
});
$("download").addEventListener("click", () => {
  try {
    save("relinked.json", "application/json", K.bibliography(report));
    $("export").close();
  } catch (e) {
    $("scopeWarning").textContent = e.zh
      ? t(e.message, e.zh)
      : t("Could not prepare the download.", "无法准备下载。");
  }
});
window.addEventListener("resize", redraw);
new ResizeObserver(redraw).observe($("paths"));
updateLocale();
demo(hash === "#conflict" || hash === "#conflict-zh", false);
