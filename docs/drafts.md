# Following a claim through two revisions

[English project guide](../README.md) · [中文](./drafts.zh-CN.md) · [Try three repeated paragraphs](https://damienharry.github.io/DamienHarry/demos/papertrail-bridge/#copies)

A reference list can have the same papers with the same number of citations and still be wrong. Review each source **where it was used**. This check works on revisions of a manuscript. For a single document and a library update, use [key review](./keys.md) to check metadata and prepare a separate bibliography.

## Local workflow

1. In your reference manager, export CSL JSON with the citation IDs used in each draft. Use the DOI field. The IDs can change between exports.
2. Convert both drafts to Pandoc JSON before citeproc. Keep the text, document filters and reader options consistent. Only use files you trust.
3. In `index.html` choose **Compare drafts → Open files**. Pick A, B and the original library. Select a fourth file if B has its own library. File names and embedded bibliography paths are never followed.
4. Select a block. Compare DOIs and annotations at each site. Check the two possible extremes for repeated text. Confirm A and B numbers only if you have independent evidence, such as tracked edits. An extra paragraph can appear on either side of a possible match.

```sh
pandoc --sandbox -f markdown -t json first.md -o first.json
pandoc --sandbox -f markdown -t json revision.md -o revision.json
node drafts.cjs first.json revision.json references.json --counts --check
node drafts.cjs first.md revision.md old.bib new.bib --pandoc --details
```

The built-in reader accepts UTF-8 JSON. With `--pandoc`, a local Pandoc 3 reads `.md` and `.markdown` as Markdown, `.bib` and `.biblatex` as BibLaTeX and `.bibtex` as BibTeX. The converted data must also fit the input limits. For the latter command, see the [Pandoc and file limits](./keys.md). Each file is capped at 16 MiB. Each library may contain 20,000 records and each document 50,000 citations. JSON with duplicate keys is refused.

## Interpreting the report

| Field | Interpretation |
| --- | --- |
| `before`, `after` | Number of cited blocks, citation sites, individual uses, uses lacking unique DOI resolution, and whether bibliography metadata appeared. |
| `sameUses` | Equal multisets of resolved DOIs. Null if any cited key lacks a unique DOI. Equal counts alone tell you nothing about placement. |
| `paired` | Number of comparable block pairs. At most one match per block. |
| `minimum`, `maximum` | Exact bounds for the number of paired blocks whose attachments changed, subject to the confirmed pairs. |
| `extraBefore`, `extraAfter` | Blocks left over after pairing. Check for rewriting, regrouping, additions, deletions or moved citation positions. |
| `unresolvedBefore`, `unresolvedAfter` | All blocks set aside because one or more cited keys in the same matching group lacks a unique DOI. |
| `uncertainGroups` | Groups admitting more than one pairing after confirmations. This can be positive even when both endpoints agree. |
| `review` | True for a nonzero upper bound, remaining ambiguity, unpaired blocks, unresolved groups or no comparable pairs. |

`--check` exits 1 on review. Otherwise success exits 0. Invalid arguments, documents and inconsistent confirmations exit 2. Without `--check` a comparison can complete successfully even if review is needed.

- The terminal summary and [`--counts`](../examples/drafts/counts.json) omit keys, DOIs, bibliography titles and manuscript words.
- `--details` includes private IDs, DOIs, site numbers, confirmed correspondences, and two complete assignments. The numbers in each site's `references` array index that side's own reference table, starting at 1. Neither report contains excerpts, titles or raw locator text. A key can itself contain identifying text.
- A and B count **cited blocks** in order of first citation, including metadata. These are separate from citation group numbers and printed footnote numbers. `--pair 1=3` fixes A1 to B3. Repeat the option to supply other distinct pairs. Recheck the numbers after either draft changes. The browser only remembers choices in the current tab.
- Filters and the excerpt switch affect the display only. Saving the offline app uses a pristine copy and the fictional examples.

## Matching rules

An anchor is a structural Pandoc block with each `Cite` replaced by a position marker. Only anchors with identical non-citation content and marker positions can pair. Object property order is irrelevant. A soft wrap is treated as a space in the surrounding prose. Direct formatting, punctuation, link destinations and attributes remain significant. A changed anchor leaves unpaired text instead of guessing the author's intent.

Supported containers include `Para`, `Plain`, `Header`, `MetaInlines`, `LineBlock`, `DefinitionList`, `Table` and `Figure`. Nested text blocks are inspected separately. Metadata is separated by top-level field. Enclosing section, list item, table row, note identity and position in the draft are **not** used to disambiguate identical paragraphs. This allows moves but can also pair unrelated text. Review the actual documents before approving an assignment.

Each site has an ordered list of sources, citation modes and exact Pandoc prefix/suffix structures, including locators. These lists form the attachment signature. Each source must have one supported, unique DOI in its own library. The [DOI normalization rules](./keys.md) apply. Citation IDs, fallback rendering, generated note numbers and citation hashes do not identify papers. An isolated key rename therefore leaves the signature unchanged. If matching DOI sequences have different authors, titles, dates or publication notices, check those separately.

A changed signature counts as one changed **block**, even when several citations differ. A different order matters even if a CSL style later sorts the group. The interface abbreviates non-text inline formatting and long labels. Use the original files for full inspection. References in rendered documents, wildcard citations, `nocite`, inline `references` and nested citation nodes are unsupported. A document without citation nodes is never enough for a clean result.

## Why there can be more than one correct answer

![The most changes pair wind with waves twice and waves with wind once.](./copies.png)

For three indistinguishable paragraphs, A cites wind, wind, waves and B cites wind, waves, waves. Pairing equal papers first leaves one change. Pairing wind with waves whenever possible gives three. Confirming A1 → B1 forces the total down to one. Neither example proves which paragraph moved.

For one anchor, set aside the confirmed pairs and count their changes separately. Let `m` and `n` be the remaining lengths. We insist on `k = min(m,n)` real pairs. Pad the shorter list at the end with missing entries so both lists have length `N = max(m,n)`. A missing partner counts as extra and contributes no change. For each signature `i` let `aᵢ` and `bᵢ` denote the multiplicities.

- The fewest changes equal `k − Σ min(aᵢ, bᵢ)`. Pair all possible identical signatures first. No signature can supply more identical pairs than its smaller count.
- The most changes equal `k − max(0, maxᵢ(aᵢ + bᵢ − N))`. At least `aᵢ + bᵢ − N` copies must coincide. At most one signature can have a positive excess.

To attain this upper bound, group both lists by signature in a common order. For signature `i` use half-open intervals `[Aᵢ, A′ᵢ)` and `[Bᵢ, B′ᵢ)`. Take the largest of zero and `B′ᵢ − Aᵢ` over shared signatures as the shift `s`. Pair position `p` with `(p + s) mod N` on the other side.

Before wrapping, a shared signature is always skipped because `Aᵢ + s ≥ B′ᵢ`. A wrapped overlap requires `A′ᵢ + s > Bᵢ + N`. A shift chosen by a different signature `j` cannot do that. If `j` is later, then `A′ᵢ ≤ Aⱼ`. If it is earlier, then `B′ⱼ ≤ Bᵢ`. In either case `A′ᵢ + B′ⱼ − Aⱼ ≤ Bᵢ + N`. Only the signature that supplies the shift can overlap itself, and its overlap is exactly the excess above. Empty groups produce no pairs. Adding the per-group extrema and fixed changes gives the global bounds.

The implementation stores linear lists of assignments. It does not build a pairwise score matrix. Tests enumerate all injections for small generated examples, including unequal sizes and pins. Run `node --test drafts.test.cjs` to check both reported endpoints and the actual pairs. The optional `python3 draft_browser.py` uses Playwright. Choose `ENGINE=firefox` or `ENGINE=webkit` for additional runs.
