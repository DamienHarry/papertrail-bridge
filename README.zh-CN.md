# PaperTrail Bridge

**论文换了一份文献库，正文编号没变，引用的还是原来那篇文章吗？**

[两版稿件对照](https://damienharry.github.io/DamienHarry/demos/papertrail-bridge/#drafts-zh) · [打开潮汐站示例](https://damienharry.github.io/DamienHarry/demos/papertrail-bridge/#zh) · [试用冲突示例](https://damienharry.github.io/DamienHarry/demos/papertrail-bridge/#conflict-zh) · [English](./README.md) · [离线网页](./index.html) · [核对示例统计](./examples/keys/counts.json)

[![旧键 lin24a 原先引用风速仪论文，更新后却指向波浪研究。跟着连线可以找到新键 lin24c。](./docs/keys-zh.png)](https://damienharry.github.io/DamienHarry/demos/papertrail-bridge/#zh)

## 6 处引用，5 处换了出处

潮汐站[示例稿件](./examples/keys/manuscript.md)的第一句话写的是码头上的风速仪。更新文献库后，正文仍标着 `[1, p. 8]`，文末的 1 号文献却换成了波浪周期研究。4 个引用键都找得到记录，Pandoc 也没有报告缺失引用。

1. 选 `lin24a`。横向看同一行，确认同一个键现在引用什么。沿绿色连线看，风速仪论文的新键是 `lin24c`。点「下一组」看它在稿件里的另一处引用。
2. 打开「查看循环错位与元数据变化」。这三个键互换了位置，依次做文本替换可能把已改好的键再改一次。
3. 点「预览复原」。工具从更新后的库中找回同一篇论文，给它原稿使用的键。导出 `relinked.json`，仅用这一份文献库重新排版，检查正文和文末列表。

示例里的论文、DOI 和出版通知均为虚构。所有计算都在本机完成。原稿和两份输入不会被改写。

## 两版正文逐字节相同，为什么还要查引用？

[原稿](./examples/drafts/before-zh.md)和[修订稿](./examples/drafts/after-zh.md)各引用四篇论文，每篇一次。按首次出现顺序编号后，风速和浪峰两段话仍分别显示 `[1, p. 8]` 和 `[2, p. 8]`。文末两篇论文却互换了位置。

[![两版中第一段话印出来完全相同。左侧对照段落，右侧显示风速论文变成了海浪研究。](./docs/drafts-zh.png)](https://damienharry.github.io/DamienHarry/demos/papertrail-bridge/#drafts-zh)

打开「对照稿件」，先试[重复段落](https://damienharry.github.io/DamienHarry/demos/papertrail-bridge/#copies-zh)。三段正文相同，切换「最少」和「最多」，可以看到 1 段或 3 段变化的两种配法。确认 A1 对应 B1 后，范围缩至 1 段。再试[改键和调序](https://damienharry.github.io/DamienHarry/demos/papertrail-bridge/#rekey-zh)，三处引用键变了，但逐段核对后仍是原论文。

```sh
node drafts.cjs examples/drafts/before-zh.json examples/drafts/after-zh.json examples/keys/original.json --zh
node drafts.cjs examples/drafts/copies-zh.json examples/drafts/revised-zh.json examples/keys/original.json --pair 1=1 --details
```

第一条命令应报告 4 段配对、2 段变化。修订稿另有文献库时，把它放在第四个位置。`--check` 在有变化、未配对或未确认的情况返回 1。详见[配对原理、隐私和使用限制](./docs/drafts.zh-CN.md)。

## 用自己的文献库

保存 `index.html`，双击即可运行。打开「选择文件」，导入最后一次确认无误的 CSL JSON 文献库和新版导出。未提供稿件时，程序检查全部旧键，不会估计稿件中出现了多少处引用。

如需统计实际引用，请再选择 **运行 citeproc 之前的 Pandoc JSON**。可在本机用 Pandoc 3 转换 Markdown、BibLaTeX 或 BibTeX 文件。

```sh
pandoc --sandbox -f markdown -t json paper.md -o paper.json
pandoc --sandbox -f biblatex -t csljson library.bib -o library.json
pandoc --sandbox -f bibtex -t csljson old.bibtex -o old.json
```

- 程序按文档树的 `Cite` 节点统计，包含脚注中的引用，跳过代码示例。组号表示遍历顺序，可能与排版编号不同。自己导入的稿件默认隐藏上下文。可查看附近的普通文字，省略代码、原始标记和链接地址。
- 按 CSL 的 `id` 查找原键，按唯一 DOI 追踪同一文献。遇到 `citation-key` 和 `id` 不一致时以 `id` 为准，输出时对齐已有的别名字段。键区分大小写。
- 标题经过 Unicode NFC 归一化、空白合并和小写转换。请先核对 DOI 重复或缺失、题名、类型、署名和出版年冲突。在「冲突示例」中，一篇文章的 DOI 有多条记录，另一篇标题变化。处理完两项才允许导出。
- 导出范围以稿件或全部原键为准，搜索和界面筛选不缩小这个范围。书目副本保留支持的标题、作者、刊名、页码等字段，略去 URL、附件、笔记和自定义元数据。它仍含题名和 DOI，请按私人文件保管，也请保留文献管理器中的完整记录。
- 程序不联网核验 DOI 有效性，也不能判断某篇论文是否支持某个结论。请另核对新版中的页码、版次和正文引述。

单个文件上限 16 MiB，支持 2 万条文献、5 万处引用。仅使用一份外部文献库。内嵌 `references`、`nocite`、嵌套引文、通配符和会改写键的过滤器不在支持范围。Quarto 图表编号等扩展可能也使用类似引用键的标记。更多限制见[匹配规则](./docs/keys.md)。

## 在命令行复测

引用键检查需要 Node.js 22.12 或更新版本，无需安装 npm 依赖。输出文件必须是尚不存在的 `.json` 路径。

```sh
node keys.cjs examples/keys/original.json examples/keys/updated.json --document examples/keys/manuscript.json --out relinked.json --zh
node keys.cjs examples/keys/original.json relinked.json --document examples/keys/manuscript.json --check --zh
```

第一条命令找出 3 个被复用的键和 5 处指向改变的引用，写出独立文献库。第二条检查副本，4 个键的 DOI 应全部一致。

如果本机装有可信的 Pandoc 3，可以直接读取 Markdown 和 `.bib`。运行以下命令时，`.bib` 和 `.biblatex` 按 BibLaTeX 读取，`.bibtex` 按 BibTeX 读取。以 Pandoc 的解析结果为准，请另核对原始文件中的重复字段和特殊宏。

```sh
node keys.cjs old.bib updated.bib --document draft.md --pandoc --counts --check
```

`--counts` 只输出统计数据。`--details` 包含键、题名、DOI 和引用组号。两者均不包含稿件片段。`--check` 检查本次输入，遇到缺失、复用、未能验证或待核对项时返回 1，即使指定了 `--out` 并成功生成副本也一样。输入错误返回 2。建议另对副本运行检查。

## 复核更正、关注声明和撤稿

可直接将刚才的 `relinked.json` 交给 Python 3.9 以上版本运行的通知工具。

```sh
python3 notices.py relinked.json examples/keys/notices-after.json --csl --before examples/keys/notices-before.json
```

这两份[示例快照](./examples/keys/notices-after.json)有四种变化。

- 波浪研究的撤稿通知在这两份记录中首次出现。
- 风速仪一文的更正日期从年细化到日，仍算同一条更正关系。
- 时钟一文上次没有快照，无法确认这次的更正何时出现。
- 测沙一文这次缺少记录，原来的关注声明仍值得复核。

加 `--counts-only` 可输出[无日期和标识的汇总](./examples/keys/notice-counts.json)。加 `--check` 后，任一快照出现通知、记录无效或覆盖不全时返回 1。两次保存之间的差异不能单独证明通知何时生效或已被撤销。请去出版方确认原文。

原有的通知检查仍可直接使用。下面的命令读取随仓库保存的 Crossref 元数据，包含两项研究的更正、关注声明和撤稿字段。

```sh
python3 notices.py example-notice-inventory.json example-notice-snapshots.json
```

自己的快照清单用 `captured_at` 记录以 `Z` 结尾的 UTC 采集时间，用 `snapshots` 将 DOI 对应到完整的 Crossref 工作记录响应。缺少响应可填 `null`。程序会对照 `updated-by` 和 `update-to` 两个方向。单个输入文件上限为 8,000,000 字节，条目上限为 10,000。不会主动查询服务。

## 从研究草稿走到文献库

原有 Python 工具不依赖 Node.js。可将 [Deep Brain Research](https://github.com/DamienHarry/deep-brain-research) 保存的两份回答和互评交给 [Duet Evidence](https://github.com/DamienHarry/duet-evidence) 离线重放。先在两个仓库的同级目录准备好代码，再进入本项目运行。

```sh
python3 bridge.py example-review.json --both --counts-only
python3 bridge.py example-review.json optics-review --both
python3 ../duet-evidence/duet.py optics-review/packet.json --inventory optics-review/inventory.json --replay optics-review/replay.json --counts-only
```

示例里的 `S1` 有对应引语，`S2` 的直接引述与所给节选不符，`S3` 只有书目信息，`S9` 在清单中不存在。输出目录须为新目录。完整包里会包含草稿和原文片段，请妥善保管。

不同审阅包中的 `S1` 不一定代表同一篇论文。用选择清单指定审阅包和来源编号，再与保存的 CSL JSON 对照。两个审阅来源指向同一 DOI 时只生成一条书目，未核实的来源留在映射中。

```sh
python3 bibliography.py examples/bibliography/selection.json examples/bibliography/saved-csl.json refs-demo
node keys.cjs examples/bibliography/saved-csl.json refs-demo/references.json --zh
```

后续可用相同的 DOI 检查新旧导出里的键。核对文本匹配、书目身份和出版通知是三个独立步骤。

## 开发与验证

```sh
python3 -B -m unittest
node build.cjs --check
node --test
python3 render_check.py
python3 draft_check.py
python3 dev/renumber.py 12
```

最后三条需要 Pandoc 3，检查换库修复和双语稿件的实际排版，并生成 12 组随机稿件与改键对照。另提供可选的 `browser_test.py` 和 `draft_browser.py`，需要 Playwright 和配套浏览器。

[MIT 许可](./LICENSE)
