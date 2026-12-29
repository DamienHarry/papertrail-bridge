# Citation keys and evidence

[Try the example](https://damienharry.github.io/DamienHarry/demos/papertrail-bridge/) · [Project guide](../README.md) · [中文](../README.zh-CN.md)

## What gets compared

The old CSL JSON file should be the one that produced your last trusted rendering. An ID is local to a library. A DOI provides a second way to find the work after an export has been regenerated.

For each selected old key, the comparison makes two lookups.

1. **Same ID.** Find its current record, if any. A changed DOI counts as a reuse. A missing or unsupported DOI means the comparison is uncertain. A missing record counts separately.
2. **Same DOI.** Find all current records with the previous DOI. Exactly one is needed. Use its supported bibliographic fields with the previous key. This can fix a key that disappeared entirely or several keys that were reused in a cycle.

The page and CLI both use CSL `id` for lookup. A manager’s `citation-key` can differ from what Pandoc actually resolves. An existing `citation-key` field is set to the restored ID on export. See [the synthetic cycle](../examples/keys/updated.json). Keys are case-sensitive strings of up to 256 UTF-16 units with no whitespace, control characters, invisible direction controls or wildcard `*`.

An old DOI used by more than one selected key needs manual review, as do duplicate updated DOIs for a selected work. Selecting just the cited subset can remove an unrelated old alias from consideration. Duplicate IDs stop the comparison, even outside that subset. Never combine both the old and the restored libraries in a render.

## Local checks

- Trim DOI prefixes such as `doi:` and the common doi.org resolver, compare ASCII letters without regard to case and preserve punctuation. The supported subset starts with `10.`, 4 to 9 digits and a slash. Unusual suffixes, percent escapes, URL queries and fragments need inspection. No registration lookup is made.
- Compare titles with NFC normalization, collapsed whitespace and lowercase text. Rich text and math are not interpreted. Check the CSL type and the ordered author, editor and translator names. Compare issued years, including both ends of a range. Missing names or dates can agree when both records lack them.
- The output keeps supported plain fields for the work, name lists, issued date, container, collection, publisher, event, identifiers, pages and numbering. A limited set of CSL dates is accepted. Ordinary numeric date parts and literal dates work. Unsupported name and date structures may block export.
- A date refined within a year or new page numbers can appear in the renewed library. Check the changed field names in the detail pane. Recheck locators and title-dependent sorts in the rendered bibliography.
- Omitted fields include notes, URLs, attachments, abstracts and custom metadata. The updated library can still contain private or untrusted text. Use a trusted processor and review before sharing.

## Scope and limits

With no document, all old IDs are selected. With a document, only the IDs from Pandoc’s pre-citeproc `Cite` nodes are selected. Group numbers follow the document tree, including metadata and footnotes. They can differ from the final numeric labels. Repeated mentions count separately. A text window shows nearby words for orientation, omitting code, raw HTML and link destinations. It does not reconstruct an exact quotation.

```sh
pandoc --sandbox -f markdown -t json manuscript.md -o manuscript.json
pandoc --sandbox -f biblatex -t csljson library.bib -o library.json
```

Use a single external bibliography. Inline `references`, `nocite`, nested citations and wildcard IDs are unsupported. Replace any previous bibliography setting. If filters change citation keys, inspect their effect before using these results. Markdown aimed at Quarto or pandoc-crossref can contain figure and equation references that look like citations. The tool cannot infer those extensions.

The optional `--pandoc` CLI mode reads through a trusted local Pandoc executable using standard input, a fixed reader, `--sandbox` and `--fail-if-warnings`. There is no shell or document-provided filter. Conversions use Pandoc’s interpretation. Check the source separately for duplicate BibTeX fields, unsupported macros and conversion losses.

Each input for the key tool can be up to 16 MiB. Use UTF-8, at most 20,000 library records, 50,000 citations, 96 levels of JSON and 1.2 million array or object starts and separators. The new library must also fit 16 MiB. The separate Python notice tool accepts up to 8,000,000 bytes per file and 10,000 items. For very large reports, use the counts option or divide the bibliography into smaller parts.

## Notice comparisons

Run `notices.py` with two captures for the same inventory. Use `--csl` when the first argument is a CSL JSON array. The earlier capture must have a strictly earlier UTC `captured_at` time. Each capture should include work records and any linked notice records that you have saved.

The detailed audit preserves the notice dates and provenance. The comparison groups records by original DOI, notice DOI and normalized type. Citation aliases count once per work. A relation is classified as follows.

| State | Evidence |
| --- | --- |
| `first_observed` | Only in this capture, with a recorded work in the previous one |
| `prior_gap` | Only in this capture, previous work missing or invalid |
| `not_repeated` | Only in the earlier capture, current work recorded |
| `current_gap` | Only in the earlier capture, current work missing or invalid |
| `dates_changed` | Same relation with different date sets or precision |
| `repeated` | Same relation and dates in both |

These states describe the two files. They do not establish when an event actually happened or whether a notice was rescinded. A notice can still appear through a reverse link when a work snapshot is unavailable. See [the saved Crossref example](../README.md#check-recorded-corrections-concerns-and-retractions).

## Maintain the offline build

```sh
node build.cjs --check
node --test
python3 -B -m unittest
python3 render_check.py
```

Edit `src/keys.js` for shared analysis, `src/app.js` for presentation and `src/index.html` or `src/style.css` for layout. Run `node build.cjs` to refresh the standalone file with new script and style hashes. The optional render check needs Pandoc 3. For an optional UI test with Playwright for Python, run `python3 browser_test.py`. Set `ENGINE` to `chromium`, `firefox` or `webkit` using a browser installed for Playwright. All sample papers, notice relationships and DOIs in the tide station demo are fictional.
