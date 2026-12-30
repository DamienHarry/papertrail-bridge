"use strict";

// The library and draft views keep separate selections. A language change
// never swaps a local upload for an example or drops confirmed pairs.
(() => {
  const D = globalThis.PaperDrafts;
  const pageSize = 5;
  let active = false,
    choice = "swap",
    result,
    view = "min",
    rows = [],
    current = 0,
    selected = "",
    words = false;
  let readJob = 0,
    selection = 0;
  const rich = (name, ...children) => {
    const out = el(name);
    out.append(...children);
    return out;
  };
  const button = (label, action, cls = "outline") => {
    const b = el("button", cls, label);
    b.addEventListener("click", action);
    return b;
  };
  const replace = (id, text) => {
    $(id).textContent = text;
  };
  const pressed = (id, test) => $(id).setAttribute("aria-pressed", String(test));
  const speak = (message) => replace("dLive", message);
  const trim = (x, n = 100) => {
    const s =
      typeof x === "string"
        ? x
            .slice(0, n + 1)
            .replace(
              /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069]/gu,
              " ",
            )
        : "";
    return s.length > n ? s.slice(0, n).replace(/[\ud800-\udbff]$/, "") + "…" : s;
  };
  const label = (a, b) => (a ? "A" + a.number : "—") + " → " + (b ? "B" + b.number : "—");
  const key = (r) => (r.a ? "A" + r.a.number : "B" + r.b.number);
  const range = (s) => (s.minimum === s.maximum ? String(s.minimum) : s.minimum + "–" + s.maximum);
  const changes = (status) => ["source", "both", "format"].includes(status);
  const statusText = (code) =>
    t(
      ...{
        source: ["Source changed", "出处变化"],
        both: ["Citation changed", "引用有变"],
        format: ["Annotation changed", "标注变化"],
        renamed: ["Key only", "仅换键"],
        same: ["Unchanged", "一致"],
        added: ["Only in B", "仅见于 B"],
        removed: ["Only in A", "仅见于 A"],
        unresolved: ["Check DOI", "待核实"],
      }[code],
    );
  const tone = (code) =>
    changes(code) ? "alert" : code === "renamed" ? "violet" : code === "same" ? "stable" : "warn";
  function top() {
    const s = result.summary,
      local = choice === "local";
    replace(
      "dOrigin",
      local
        ? t("Your files · Two drafts", "本地文件 · 两版稿件")
        : t("Field notes · Two drafts", "码头测量日志 · 稿件对照"),
    );
    const head = $("dHeadline");
    const n = el("strong", "", range(s));
    const z = s.maximum === 0;
    if (choice === "swap")
      head.replaceChildren(
        t("Same numbers, ", "编号没变，"),
        n,
        t(" sources swapped.", " 处引错了。"),
      );
    else if (choice === "rekey")
      head.replaceChildren(
        t("New keys, ", "键名变了，"),
        el("strong", "dGreen", t("same sources.", "出处没变。")),
      );
    else if (!s.paired)
      head.replaceChildren(t("No blocks ready to compare.", "没有可直接对照的段落。"));
    else if (z)
      head.replaceChildren(
        t("Paired citations ", "配对段落的引用"),
        el("strong", "dGreen", t("agree.", "一致。")),
      );
    else
      head.replaceChildren(
        n,
        t(s.maximum === 1 ? " block may differ." : " blocks may differ.", " 段引用可能有变。"),
      );
    const note = {
      swap: t(
        "The printed sentences match byte for byte. Compare the papers behind [1] and [2].",
        "排版后的两版正文逐字节相同。看一看 [1] 和 [2] 实际指向的两篇论文。",
      ),
      rekey: t(
        "Three citation IDs changed and the paragraphs moved. Each claim still cites the same paper and page.",
        "三个引用键更名，四段文字调序。逐段核对，引用的论文和页码依然相同。",
      ),
      copies: t(
        "Three identical paragraphs. Compare both possible extremes or confirm a pair you can verify.",
        "三段正文完全相同。切换两种极端配法，或确认一对有依据的对应关系。",
      ),
      local:
        s.sameUses === null
          ? t(
              "Some sources could not be verified. Check all blocks set aside below.",
              "有出处无法唯一确认，请核对下方暂时搁置的段落。",
            )
          : !s.before.uses && !s.after.uses
            ? t(
                "No Cite nodes. Check that you exported before citeproc.",
                "没有检测到引用。请确认在运行 citeproc 前导出了文稿。",
              )
            : s.sameUses
              ? t(
                  "Each DOI is cited just as often in both drafts. Check the order and annotations below.",
                  "两版对每个 DOI 的引用次数相同。请逐段查看出处顺序与标注。",
                )
              : t(
                  "Citation counts by DOI differ. Check the paired blocks and any unmatched text.",
                  "两版对各 DOI 的引用次数不同。请检查配对结果和余下的段落。",
                ),
    };
    replace("dSummary", note[choice]);
    const counts = $("dStats");
    counts.replaceChildren();
    for (const [value, title, code] of [
      [s.before.uses + " → " + s.after.uses, t("Citations", "两版引用次数"), ""],
      [s.paired, t("Paired blocks", "已配对段落"), ""],
      [s.paired ? range(s) : "—", t("Changed", "变化段落"), s.maximum ? "alert" : "stable"],
    ]) {
      const cell = el("div", code);
      cell.append(el("b", "", String(value)), el("span", "", title));
      counts.append(cell);
    }
    for (const [id, kind] of [
      ["dSwap", "swap"],
      ["dCopies", "copies"],
      ["dRekey", "rekey"],
    ])
      pressed(id, kind === choice);
    replace("dWords", words ? t("Hide excerpts", "隐藏原句") : t("Show excerpts", "显示原句"));
    pressed("dWords", words);
    $("dSearch").placeholder = t("Block, key, title or DOI", "查找段号、键、题名或 DOI");
    replace("dMin", t("Fewest · ", "最少 · ") + s.minimum);
    replace("dMax", t("Most · ", "最多 · ") + s.maximum);
    pressed("dMin", view === "min");
    pressed("dMax", view === "max");
    $("dExtremes").hidden = !s.uncertainGroups;
    const ambiguity = s.uncertainGroups
      ? t(
          `${s.uncertainGroups} groups fit more than one pairing. This is one possible assignment.`,
          `${s.uncertainGroups} 组有多种配法。当前只展示其中一种。`,
        )
      : t(
          "A and B number only the blocks containing citations.",
          "A 表示原稿，B 表示修订稿。编号只统计含引用的段落。",
        );
    replace("dExplain", ambiguity);
    $("dReset").hidden = !s.pinned;
    replace(
      "dLimitsTitle",
      s.review
        ? t("What still needs review", "还要核对什么")
        : t("No changes in comparable citations", "可比引用一致"),
    );
    const warnings = [];
    if (s.extraBefore || s.extraAfter)
      warnings.push(
        t(
          `Unpaired blocks in A / B · ${s.extraBefore} / ${s.extraAfter}. Check edits and moved citation positions.`,
          `原稿有 ${s.extraBefore} 段、修订稿有 ${s.extraAfter} 段未配对。请检查改写和引文位置变化。`,
        ),
      );
    if (s.unresolvedBefore || s.unresolvedAfter)
      warnings.push(
        t(
          `Unresolved groups hold ${s.unresolvedBefore} / ${s.unresolvedAfter} blocks in A / B. Check missing IDs and duplicate or absent DOIs.`,
          `有疑问的组共涉及原稿 ${s.unresolvedBefore} 段、修订稿 ${s.unresolvedAfter} 段。请检查缺失的引用键、重复或缺失的 DOI。`,
        ),
      );
    if (s.pinned)
      warnings.push(
        t(
          `Results assume ${s.pinned} confirmed pair(s).`,
          `以上结果以已确认的 ${s.pinned} 对段落为前提。`,
        ),
      );
    if (s.uncertainGroups)
      warnings.push(
        t(
          "The interval covers all maximum-size pairings in comparable groups. Verify repeated blocks before accepting a mapping.",
          "变化范围覆盖可比组中所有尽可能多配对的情况。重复段落需要人工确认。",
        ),
      );
    if (!warnings.length)
      warnings.push(
        t(
          "The comparison covers citation order, DOIs, modes and affixes. Check titles, metadata and support for each claim separately.",
          "此处核对 DOI、顺序、引文模式和前后缀。题名、元数据和论文能否支持论断仍需另行检查。",
        ),
      );
    replace("dCaution", warnings.join(" "));
    replace(
      "dLibrary",
      s.before.bibliography || s.after.bibliography
        ? t(
            "Only supplied libraries are used. Bibliography paths in the drafts were ignored.",
            "只使用提供的文献库，未读取稿件中的 bibliography 路径。",
          )
        : "",
    );
  }
  function search() {
    const needle = $("dSearch").value.trim().normalize("NFC").toLowerCase();
    const filter = $("dFilter").value;
    const matched = new Map();
    const includes = (ref) => {
      if (!matched.has(ref))
        matched.set(
          ref,
          [ref.key, ref.doi, trim(ref.title, 4096)].some(
            (v) => v && v.normalize("NFC").toLowerCase().includes(needle),
          ),
        );
      return matched.get(ref);
    };
    const fits = (prefix, b) =>
      b &&
      (prefix + b.number === needle || b.sites.some((s) => s.items.some((x) => includes(x.ref))));
    rows = result[view].filter((row) => {
      const { a, b, status, group, fixed } = row;
      const extra = status === "added" || status === "removed";
      if (
        (filter === "changed" && !changes(status)) ||
        (filter === "attention" &&
          !(changes(status) || extra || group.blocked || (group.ambiguous && !fixed))) ||
        (filter === "extra" && !extra) ||
        (filter === "renamed" && status !== "renamed") ||
        (filter === "fixed" && !fixed)
      )
        return false;
      return !needle || fits("a", a) || fits("b", b);
    });
    const n = rows.findIndex((x) => key(x) === selected);
    if (n >= 0) current = Math.floor(n / pageSize);
    current = Math.min(Math.max(0, Math.ceil(rows.length / pageSize) - 1), current);
    if (n < 0) {
      selected = rows.length ? key(rows[current * pageSize]) : "";
      selection = 0;
    }
    draw();
  }
  function quote(block) {
    if (!words || !block?.context) return null;
    const { before, after } = block.context;
    if (!before && !after) return null;
    const out = el("span", "dQuote");
    out.dir = "auto";
    const mark =
      choice === "swap" ? "[" + block.number + (block.number < 3 ? ", p. 8" : "") + "]" : "[…]";
    out.append(before ? before + " " : "", el("span", "dMarker", mark), after ? " " + after : "");
    return out;
  }
  function line(block) {
    if (!block) return el("span", "dGhost", "—");
    const x = block.sites[0].items[0],
      ref = x.ref;
    const n = block.sites.reduce((sum, s) => sum + s.items.length, 0);
    const short = el("span", "dRef");
    const text = trim(ref.title || ref.doi || ref.key, 76);
    const title = el("span", "", text);
    title.dir = "auto";
    short.append(el("code", "", trim(ref.key, 42) + (n > 1 ? " +" + (n - 1) : "")), title);
    return short;
  }
  function draw() {
    const holder = $("dRows");
    holder.replaceChildren();
    const showing = rows.slice(current * pageSize, (current + 1) * pageSize);
    $("dEmpty").hidden = !!showing.length;
    for (const row of showing) {
      const { a, b, status, group, fixed } = row;
      const item = button(
        "",
        () => {
          selected = key(row);
          selection = 0;
          for (const n of holder.children) n.setAttribute("aria-pressed", String(n === item));
          inspect(row);
          if (matchMedia("(max-width: 924px)").matches) $("dReason").focus();
          else speak(label(a, b) + " · " + statusText(status));
        },
        "dRow " + tone(status),
      );
      item.setAttribute("aria-pressed", String(selected === key(row)));
      const flag = fixed
        ? t("Confirmed", "已确认")
        : group.ambiguous
          ? t("Possible pair", "一种配法")
          : "";
      const stripe = el("span", "dStripe");
      stripe.append(el("span", "tiny", label(a, b)), el("span", "dStatus", statusText(status)));
      if (flag) stripe.append(el("span", "dFlag", flag));
      item.append(stripe);
      const words = quote(a || b);
      if (words) item.append(words);
      const refs = el("span", "dRefs");
      const arrow = el("span", "dArrow", "→");
      arrow.setAttribute("aria-hidden", "true");
      refs.append(line(a), arrow, line(b));
      item.append(refs);
      holder.append(item);
    }
    $("dPager").hidden = rows.length <= pageSize;
    $("dPrev").disabled = current === 0;
    $("dNext").disabled = (current + 1) * pageSize >= rows.length;
    replace(
      "dPage",
      `${current * pageSize + 1}–${current * pageSize + showing.length} / ${rows.length}`,
    );
    inspect(showing.find((x) => key(x) === selected));
  }
  function annotation(x) {
    const mode = {
      NormalCitation: t("Normal", "常规"),
      AuthorInText: t("Author in text", "作者在正文中"),
      SuppressAuthor: t("Author omitted", "省略作者"),
    }[x.mode];
    const text = (nodes) =>
      nodes
        .map((node) => {
          if (node?.t === "Str" && typeof node.c === "string") return node.c;
          if (["Space", "SoftBreak", "LineBreak"].includes(node?.t)) return " ";
          return "…";
        })
        .join("");
    if (!x.prefix.length && !x.suffix.length) return mode;
    if (!words) return mode + t(" · affix hidden", " · 前后缀已隐藏");
    return mode + "  ·  " + trim(text(x.prefix) + "@" + x.ref.key + text(x.suffix), 250);
  }
  function paper(prefix, entry) {
    const section = el("div", "dPaper");
    const heading = el("div", "tiny", prefix);
    section.append(heading);
    if (!entry) {
      section.append(el("p", "dNote", t("No corresponding citation here.", "此处没有对应引文。")));
      return section;
    }
    const { ref } = entry;
    const title = el("h3", "", trim(ref.title, 350) || t("No title", "无题名"));
    title.dir = "auto";
    heading.append(el("code", "", ref.key));
    section.append(title, el("code", "dDOI", ref.doi || "—"), el("p", "dNote", annotation(entry)));
    if (ref.problem) {
      section.append(
        el(
          "p",
          "dTrouble",
          t(
            ...{
              missing: ["ID absent from the library", "库中没有此键"],
              doi: ["No supported DOI", "缺少可识别的 DOI"],
              multiple: ["Several entries have this DOI", "库中有多个条目使用此 DOI"],
            }[ref.problem],
          ),
        ),
      );
    }
    return section;
  }
  function apply(next) {
    result = D.match(result, next);
    if (!result.summary.uncertainGroups) view = "min";
    selection = 0;
    top();
    search();
    const text =
      t("Confirmed pairs · ", "已确认配对 · ") +
      result.pins.length +
      t(". Changed blocks · ", "　变化段落 · ") +
      range(result.summary);
    speak(text);
    $("dReason").focus();
  }
  function pairControl(row, area) {
    const { group: g, fixed, a, b } = row;
    if (g.blocked || (!g.ambiguous && !fixed)) return;
    const panel = el("div", "dConfirm");
    panel.append(
      el(
        "h3",
        "",
        fixed
          ? t("Confirmed pair", "已确认的配对")
          : t("Recognize this paragraph?", "能确认这两段吗？"),
      ),
    );
    if (fixed) {
      panel.append(
        button(t("Undo ", "取消确认 ") + label(a, b), () =>
          apply(result.pins.filter(([i]) => i !== a.number)),
        ),
      );
    } else {
      panel.append(
        el(
          "p",
          "dHint",
          t(
            "Only confirm a pair when you have evidence beyond the text. Use the cited block numbers.",
            "仅在有其他依据时确认。请填写两版中含引用的段落编号。",
          ),
        ),
      );
      const inputs = el("div", "buttons");
      const field = (side, value, total) => {
        const id = "dPick" + side,
          input = el("input");
        input.type = "number";
        input.min = "1";
        input.max = String(total);
        input.id = id;
        input.value = value ? String(value.number) : "";
        input.inputMode = "numeric";
        const name = el("label", "", side);
        name.htmlFor = id;
        inputs.append(name, input);
        return input;
      };
      const x = field("A", a, result.left.blocks.length),
        y = field("B", b, result.right.blocks.length);
      const error = el("p", "dTrouble");
      error.setAttribute("role", "alert");
      inputs.append(
        button(
          t("Confirm pair", "确认配对"),
          () => {
            const i = x.valueAsNumber,
              j = y.valueAsNumber;
            if (
              !Number.isSafeInteger(i) ||
              !Number.isSafeInteger(j) ||
              !g.before.some((v) => v.number === i) ||
              !g.after.some((v) => v.number === j)
            ) {
              error.textContent = t(
                "Use two numbers from this group of matching paragraphs.",
                "请在本组相同段落中选取两个编号。",
              );
              return;
            }
            if (result.pins.some(([p, q]) => p === i || q === j)) {
              error.textContent = t(
                "One of these blocks is already paired. Undo it first.",
                "其中一段已确认配对，请先取消对应的确认。",
              );
              return;
            }
            selected = "A" + i;
            apply([...result.pins, [i, j]]);
          },
          "filled",
        ),
      );
      panel.append(inputs, error);
    }
    area.append(panel);
  }
  function inspect(row) {
    const area = $("dFocus");
    area.replaceChildren();
    replace("dPair", row ? label(row.a, row.b) : "");
    $("dBack").hidden = !row;
    if (!row) {
      area.append(
        el(
          "p",
          "dHint",
          t("Choose a block to inspect its references.", "选择一个段落，查看引用的文献。"),
        ),
      );
      return;
    }
    const { a, b, status, group: g } = row;
    const messages = {
      source: t("At least one position cites a different DOI.", "至少一个位置的 DOI 换了。"),
      both: t(
        "Check the order, number of cited papers and annotations.",
        "请检查文献顺序、数量和标注。",
      ),
      format: t(
        "Same DOI sequence. Check mode, prefix or locator.",
        "DOI 顺序相同。请检查引文模式、前缀或页码。",
      ),
      renamed: t(
        "Different keys lead to the same DOIs in the same order.",
        "引用键有变，DOI 和顺序相同。",
      ),
      same: t("The keys, DOIs, modes and annotations agree.", "引用键、DOI、模式和标注一致。"),
      removed: t("No partner in B under this pairing.", "此配法下在 B 中没有对应段。"),
      added: t("No partner in A under this pairing.", "此配法下在 A 中没有对应段。"),
      unresolved: t(
        "A key in this group lacks a unique DOI. No pair was assumed.",
        "本组含未能唯一确认 DOI 的引用键，暂不配对。",
      ),
    };
    const message = el("div", "dDiagnosis " + tone(status));
    message.append(el("b", "", statusText(status)), el("span", "", messages[status]));
    area.append(message);
    const slots = [];
    for (let i = 0; i < Math.max(a?.sites.length || 0, b?.sites.length || 0); i++) {
      const l = a?.sites[i]?.items || [],
        r = b?.sites[i]?.items || [];
      for (let j = 0; j < Math.max(l.length, r.length); j++) {
        const x = l[j],
          y = r[j];
        slots.push({
          i,
          j,
          x,
          y,
          different:
            !x ||
            !y ||
            x.ref.doi !== y.ref.doi ||
            x.mode !== y.mode ||
            JSON.stringify(x.prefix) !== JSON.stringify(y.prefix) ||
            JSON.stringify(x.suffix) !== JSON.stringify(y.suffix),
        });
      }
    }
    if (selection >= slots.length) selection = 0;
    if (selection === 0 && slots.length > 1 && changes(status) && selectedSlotRow !== row) {
      selection = Math.max(
        0,
        slots.findIndex((x) => x.different),
      );
    }
    selectedSlotRow = row;
    const { x, y, i, j } = slots[selection];
    if (slots.length > 1) {
      const toolbar = el("div", "dSlot bar");
      const move = (step) => {
        selection += step;
        inspect(row);
        $("dReason").focus();
      };
      const prev = button(t("Previous", "上一条"), () => move(-1));
      const next = button(t("Next", "下一条"), () => move(1));
      prev.disabled = selection === 0;
      next.disabled = selection === slots.length - 1;
      toolbar.append(prev, el("span", "tiny", selection + 1 + " / " + slots.length), next);
      area.append(
        toolbar,
        el(
          "p",
          "dHint",
          t(`Site ${i + 1}, item ${j + 1}`, `第 ${i + 1} 处引用，第 ${j + 1} 条文献`),
        ),
      );
    }
    const papers = el("div", "dPapers");
    if (a) papers.append(paper(t("A · Original", "A · 原稿"), x));
    if (b) papers.append(paper(t("B · Revision", "B · 修订稿"), y));
    area.append(papers);
    if (choice === "swap" && a?.number <= 2) {
      const note = el("div", "dProof");
      note.append(
        el("b", "", t("Both drafts print ", "两版均显示 ") + `[${a.number}, p. 8]`),
        el(
          "p",
          "",
          t(
            "The numeric style assigns labels in order of first use. The references at the end changed.",
            "数字样式按首次引用顺序编号，文末参考文献已变化。",
          ),
        ),
      );
      area.append(note);
    }
    if (g.ambiguous || row.fixed)
      area.append(
        el(
          "p",
          "dNote",
          t("This group · ", "本组 · ") +
            g.before.length +
            " / " +
            g.after.length +
            t(" blocks · changes ", " 段 · 变化 ") +
            range(g),
        ),
      );
    pairControl(row, area);
  }
  let selectedSlotRow = null;
  function resetSearch() {
    current = 0;
    selected = "";
    selection = 0;
    selectedSlotRow = null;
    $("dSearch").value = "";
    $("dFilter").value = "all";
  }
  function present(r, kind) {
    choice = kind;
    result = r;
    view = "min";
    words = kind !== "local";
    resetSearch();
    top();
    search();
  }
  function example(kind) {
    const file = (name) => examples.drafts[name + (zh ? "-zh" : "")];
    const [one, two] =
      kind === "copies"
        ? ["copies", "revised"]
        : ["before", kind === "rekey" ? "rekeyed" : "after"];
    return D.compare(
      file(one),
      file(two),
      examples.original,
      kind === "rekey" ? examples.updated : undefined,
    );
  }
  function route() {
    const viewName = active
      ? { copies: "copies", rekey: "rekey", swap: "drafts", local: "drafts" }[choice]
      : mode === "conflict"
        ? "conflict"
        : "keys";
    const place = "#" + viewName + (zh ? "-zh" : "");
    if (location.hash !== place) {
      try {
        history.replaceState(null, "", place);
      } catch {
        /* An embedded copy may disallow URL changes. */
      }
    }
  }
  function shell() {
    $("draftView").hidden = !active;
    $("keyView").hidden = active;
    $("keySkip").hidden = active;
    $("dSkip").hidden = !active;
    $("sample").hidden = active;
    $("problem").hidden = active;
    replace("dSwitch", active ? t("Check keys", "核对引用键") : t("Compare drafts", "对照稿件"));
    $("dSwitch").setAttribute("aria-controls", active ? "keyView" : "draftView");
    if (active) document.title = "PaperTrail Bridge · " + t("Compare drafts", "稿件对照");
  }
  const ids = ["dA", "dB", "dOld", "dNew"];
  function invalidateFiles() {
    readJob++;
    $("dRun").disabled = false;
    $("dRemove").hidden = !$("dNew").files.length;
    replace("dError", "");
  }
  $("open").addEventListener("click", () => {
    if (!active) return;
    invalidateFiles();
    $("dFiles").showModal();
  });
  for (const id of ids) $(id).addEventListener("change", invalidateFiles);
  $("dFiles").addEventListener("close", () => {
    for (const id of ids) $(id).value = "";
    invalidateFiles();
  });
  $("dRemove").addEventListener("click", () => {
    $("dNew").value = "";
    invalidateFiles();
    $("dNew").focus();
  });
  $("dRun").addEventListener("click", async () => {
    const files = ids.map((k) => $(k).files[0]);
    if (files.slice(0, 3).some((x) => !x)) {
      replace(
        "dError",
        t("Select both drafts and the first library.", "请选择两份稿件和原稿文献库。"),
      );
      return;
    }
    if (files.some(tooBig)) {
      replace("dError", t("Each file must be at most 16 MiB.", "每个文件不能超过 16 MiB。"));
      return;
    }
    const job = ++readJob,
      valid = () => job === readJob && $("dFiles").open;
    $("dRun").disabled = true;
    replace("dError", t("Reading files…", "正在读取文件…"));
    let stage = 0;
    try {
      const inputs = [];
      for (const f of files) {
        if (!f) continue;
        const bytes = await f.arrayBuffer();
        if (!valid()) return;
        inputs.push(K.decode(bytes));
        stage++;
      }
      stage = files.length;
      const report = D.compare(...inputs);
      if (!valid()) return;
      present(report, "local");
      $("dFiles").close();
      route();
      $("dHeadline").focus();
    } catch (e) {
      if (!valid()) return;
      stage = e.fileIndex ?? stage;
      const name =
        stage < files.length
          ? document.querySelector('label[for="' + ids[stage] + '"]').textContent + " · "
          : "";
      replace(
        "dError",
        name + (e.zh ? t(e.message, e.zh) : t("Could not read these files.", "无法读取所选文件。")),
      );
    } finally {
      if (valid()) $("dRun").disabled = false;
    }
  });
  $("dSwitch").addEventListener("click", () => {
    active = !active;
    updateLocale();
    shell();
    if (active) {
      if (!result) present(example("swap"), "swap");
      else {
        top();
        search();
      }
    } else render();
    route();
    $(active ? "dHeadline" : "title").focus();
  });
  $("lang").addEventListener("click", () => {
    shell();
    if (result && choice !== "local") result = D.match(example(choice), result.pins);
    if (active) {
      top();
      search();
    }
    route();
  });
  for (const [id, kind] of [
    ["dSwap", "swap"],
    ["dCopies", "copies"],
    ["dRekey", "rekey"],
  ]) {
    $(id).addEventListener("click", () => {
      present(example(kind), kind);
      route();
      speak($("dHeadline").textContent);
    });
  }
  $("dWords").addEventListener("click", () => {
    words = !words;
    top();
    draw();
  });
  for (const name of ["min", "max"])
    $(name === "min" ? "dMin" : "dMax").addEventListener("click", () => {
      view = name;
      selection = 0;
      top();
      search();
      speak($("dExplain").textContent + " " + range(result.summary));
    });
  function filter() {
    current = 0;
    selected = "";
    selection = 0;
    search();
    speak(t("Blocks shown · ", "显示段落 · ") + rows.length);
  }
  $("dSearch").addEventListener("input", filter);
  $("dFilter").addEventListener("change", filter);
  $("dClear").addEventListener("click", () => {
    resetSearch();
    search();
    $("dSearch").focus();
  });
  for (const [id, delta] of [
    ["dPrev", -1],
    ["dNext", 1],
  ])
    $(id).addEventListener("click", () => {
      current += delta;
      selection = 0;
      selected = key(rows[current * pageSize]);
      draw();
      $("dMapTitle").focus();
    });
  $("dBack").addEventListener("click", () =>
    $("dRows").querySelector('[aria-pressed="true"]')?.focus(),
  );
  $("dReset").addEventListener("click", () => {
    resetSearch();
    apply([]);
  });
  function exportJSON(name, value) {
    save(name, "application/json", JSON.stringify(value, null, 2) + "\n");
    speak(t("Prepared ", "已准备 ") + name);
  }
  $("dCounts").addEventListener("click", () => exportJSON("draft-counts.json", D.counts(result)));
  $("dPrivate").addEventListener("click", () => $("dExport").showModal());
  $("dSave").addEventListener("click", () => {
    exportJSON("draft-pairings.json", D.details(result));
    $("dExport").close();
  });
  const start = hash.replace(/-zh$/, "");
  if (["#drafts", "#copies", "#rekey"].includes(start)) {
    active = true;
    const kind = start === "#copies" ? "copies" : start === "#rekey" ? "rekey" : "swap";
    shell();
    present(example(kind), kind);
  }
})();
