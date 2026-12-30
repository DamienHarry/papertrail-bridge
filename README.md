# PaperTrail Bridge

**Would you notice if your bibliography changed which paper you cited?** Four keys still work. Five of six citations now lead to the wrong source.

[Compare drafts](https://damienharry.github.io/DamienHarry/demos/papertrail-bridge/#drafts) · [Try the tide station](https://damienharry.github.io/DamienHarry/demos/papertrail-bridge/) · [Inspect a conflict](https://damienharry.github.io/DamienHarry/demos/papertrail-bridge/#conflict) · [中文](./README.zh-CN.md) · [Offline HTML](./index.html) · [Sample counts](./examples/keys/counts.json)

[![The old lin24a cited wind sensors. After the update it points to wave intervals. The wind paper moved to lin24c.](./docs/keys.png)](https://damienharry.github.io/DamienHarry/demos/papertrail-bridge/)

## Catch a silent change

In this [fictional manuscript](./examples/keys/manuscript.md), the sentence about wind sensors still ends with `[1, p. 8]` after the library is updated. The new reference 1 is a paper about waves.

1. Select **lin24a**. Read straight across to see what the same key cites now. Follow the green line to **lin24c**, where the wind paper moved. Choose **Next** to see the second mention.
2. Choose **Preview repair**. Three keys form a cycle. Swapping them one at a time would risk replacing a key twice.
3. Export a separate CSL JSON file that assigns the original keys to the matching current records. Use it as this manuscript’s only bibliography and render again. Both input files and the manuscript stay unchanged.

Open `index.html` offline. It works without a server or an account. Use two CSL JSON files to compare every original key, or add a Pandoc JSON document to count just the actual citations. Code examples are ignored. For local documents, the surrounding words start hidden and stay out of all exports.

## Did a revision move the citation to a different claim?

The [original](./examples/drafts/before.md) and [revision](./examples/drafts/after.md) cite each DOI exactly once. The rendered body is byte-for-byte identical with the supplied numeric style. Yet the sentence about wind now cites a wave study.

[![Two revisions print the same citation numbers while the first two paragraphs swap sources.](./docs/drafts.png)](https://damienharry.github.io/DamienHarry/demos/papertrail-bridge/#drafts)

Open **Compare drafts**. Try [repeated text](https://damienharry.github.io/DamienHarry/demos/papertrail-bridge/#copies) and switch between **Fewest** and **Most**. Three indistinguishable paragraphs admit either 1 or 3 changes at the extremes. Confirm A1 → B1 and the interval collapses to 1. [Rekey & move](https://damienharry.github.io/DamienHarry/demos/papertrail-bridge/#rekey) preserves every assignment, despite the moved paragraphs and renamed keys.

```sh
node drafts.cjs examples/drafts/before.json examples/drafts/after.json examples/keys/original.json --counts
node drafts.cjs examples/drafts/copies.json examples/drafts/revised.json examples/keys/original.json --pair 1=1 --details
```

The first reports **2 changed blocks out of 4**. Supply a fourth path if the second draft uses its own library. To compare Markdown and BibLaTeX locally, use `--pandoc`. Add `--check` to exit 1 on changes, unpaired blocks or unresolved matches. [How matching, privacy and bounds work](./docs/drafts.md).

## Reproduce the key repair

Use Node.js 22.12+ without a package install. The destination must be a new `.json` file.

```sh
node keys.cjs examples/keys/original.json examples/keys/updated.json --document examples/keys/manuscript.json --counts --out relinked.json
node keys.cjs examples/keys/original.json relinked.json --document examples/keys/manuscript.json --check
```

The first run reports 3 reused keys, 0 missing and 5 affected citations. The second finds all four IDs linked to the original DOIs. With a trusted Pandoc 3 on your path, run `python3 render_check.py`. It checks the numeric and author-date renderings byte for byte and uses only temporary output files.

Already using BibLaTeX and Markdown? Enable the local Pandoc reader explicitly. Use `.bibtex` for Pandoc’s BibTeX reader. Files ending in `.bib` or `.biblatex` use BibLaTeX.

```sh
node keys.cjs old.bib updated.bib --document draft.md --pandoc --check --counts
```

- `--check` returns 1 if the **input** needs attention, even when you also request a repaired file. Check the new file in a second run. Invalid input returns 2.
- `--counts` omits IDs, titles and text. `--details` includes private IDs, DOIs, titles and group positions. The renewed library includes bibliographic data, even if you filter the screen.
- Automatic matching needs a unique DOI, comparable title and matching type. If credits or publication years differ, the match needs review. If any selected key needs review, the export stops. Review figure references and other filter-specific keys separately. See [matching rules and file limits](./docs/keys.md).

To check the offline app and CLI, run `node build.cjs --check` and `node --test`. With Pandoc 3 installed, `python3 draft_check.py` verifies the two drafts in English and Chinese, including the rendered numbers and changed bibliography. `python3 dev/renumber.py 12` generates twelve more comparisons and rekeying controls in temporary directories.

## Check saved notices for these papers

Try this with `relinked.json` from the first command. The example records are fictional.

```sh
python3 notices.py relinked.json examples/keys/notices-after.json --csl --before examples/keys/notices-before.json
```

One retraction appears for the first time in these captures. The wind paper’s correction acquired a more precise date. The clock paper lacks an earlier snapshot. The sand paper’s concern remains worth checking even though its latest work response is missing. See [the four kinds of change](./examples/keys/notice-counts.json).

Use `--counts-only` for a summary with no dates or identifiers. Add `--check` to exit 1 when either capture has notices, invalid records or incomplete coverage. A captured link is a reason to consult the publisher. Its absence cannot certify a work.

## Review a saved research draft

The original Python 3.9+ tools run independently. `bridge.py` is an adapter from [Deep Brain Research](https://github.com/DamienHarry/deep-brain-research) review JSON to [Duet Evidence](https://github.com/DamienHarry/duet-evidence) offline replay. It preserves the question and nonempty excerpts, and keeps drafts separate from peer critiques. It has no external dependencies and does not use the network.

## Try the synthetic optics fixture

```sh
python3 bridge.py example-review.json optics-replay
python3 /path/to/duet.py optics-replay/packet.json --replay optics-replay/replay.json
```

Download the [compatible Duet script](https://github.com/DamienHarry/duet-evidence/blob/aa8147c9c0fa3d5752ae70442bcfb3228d23f7aa/duet.py) separately. Use `--replay`, not `--live`: no API key is needed. For a real run replace `example-review.json` with your saved Deep Brain review. The destination must be new. For critiques, add `--critique` and use a different output directory.

- **packet.json:** question and nonempty excerpts.
- **replay.json:** original model drafts or critiques.
- **inventory.json:** bibliographic metadata and bracketed source IDs, classifying known excerpts, metadata-only sources, and unknown IDs. Compare `duet_packet_sha256` with Duet's `packet_sha256`. It covers the question and excerpts, not the answers or metadata.

Duet treats metadata-only IDs as absent from the excerpt packet; distinguish them using the inventory. Expect a matching quote on S1, an unmatched quote on S2, a metadata-only citation S3, and unknown S9. With no excerpts, only the inventory is written.

A quote match verifies text against the supplied excerpt with Duet's whitespace normalization. It does not prove a scientific claim. Review generated files for private text before sharing.

Run `python3 -m unittest -v` to test the adapter. [MIT](LICENSE). Neither upstream implementation is bundled.

## Compare a draft and its peer critique

```sh
python3 bridge.py example-review.json --both --counts-only --check
python3 bridge.py example-review.json paired-review --both
python3 ../duet-evidence/duet.py paired-review/packet.json --inventory paired-review/inventory.json --replay paired-review/replay.json --counts-only --check
```

The first command writes no files. It compares the DeepSeek draft with
the Kimi critique and vice versa. The first pair shares one source ID in
this fixture. Two IDs appear in the draft alone. A repeated citation within
one answer counts once. Mentioning the same source does not imply agreement.

The second command writes a fresh directory. Alongside the draft replay,
`critique.json` contains the critiques. The inventory adds
`critique_citations` and `comparison`. With no excerpts, the inventory is
still the only file. The third command uses the current
[Duet Evidence](https://github.com/DamienHarry/duet-evidence) checkout to
distinguish unknown IDs from metadata-only IDs and check direct quotes.

`--check` exits 1 for any requested answer with an unknown ID, a metadata-only
citation or no cited excerpt. Results are still produced. Malformed input,
duplicate keys, a conflicting metadata-only record, files over 16 MB or an
existing destination exit 2. By default a successful conversion exits 0.
`--counts-only` omits prose, IDs, titles, DOIs and fingerprints. Review the
remaining aggregate counts before sharing them.

## Follow a direct quote into a revised handout

The optics example includes a direct quote from S1 and a sentence missing from S2. With a current [Duet Evidence](https://github.com/DamienHarry/duet-evidence) checkout next to this project, try the following in a fresh directory layout from the PaperTrail Bridge root.

```sh
python3 bridge.py example-review.json quote-review --both
python3 ../duet-evidence/duet.py quote-review/packet.json --inventory quote-review/inventory.json --replay quote-review/replay.json --export-highlights S1 optics
node ../duet-evidence/anchors.cjs optics/original.txt examples/expanded-screen.txt optics/highlights.jsonld --locations --check
```

The S1 text moves from line 1 to line 5 in the [expanded handout](examples/expanded-screen.txt). Open the [offline review](https://damienharry.github.io/DamienHarry/demos/duet-evidence/) and load the same three local files to inspect the match. Changing the export to `S2` with a new destination blocks it because the quote is missing. Export only checks the chosen source. It does not resolve the other issues in this example.

The export writes the **complete selected excerpt** and new Web Annotation highlights with nearby text. Keep them private. It requires no API key or model request.

## Check recorded corrections, concerns, and retractions

Citation matching and publication status are separate checks. A DOI can resolve and
still have a correction, expression of concern, or retraction. Audit a saved
Crossref snapshot offline, without sending the inventory, questions, or excerpts:

```sh
python3 notices.py example-notice-inventory.json example-notice-snapshots.json
```

The [optics article](https://doi.org/10.1038/s41567-022-01876-6) gives one
correction. The [materials article](https://doi.org/10.1038/s41586-023-05742-0)
gives three distinct events: a correction, an expression of concern, and a
retraction. Duplicate records for the November 2023 retraction are combined but
their publisher and Retraction Watch provenance stays visible. The demo bundles
only factual update fields from four public [Crossref REST responses](https://www.crossref.org/documentation/retrieve-metadata/retraction-watch/),
recorded on 2026-12-06 at 01:33:36 UTC. No article text is bundled.

For your own run, use the `inventory.json` written by Bridge and create a JSON
manifest with these two keys:

- `captured_at`: when you captured the snapshots, in UTC with a trailing `Z`.
- `snapshots`: mapping from DOI to the **whole** saved Crossref work response
  JSON object (for example, from `https://api.crossref.org/works/10.1038/s41567-022-01876-6`).
  Leave a DOI out or set it to JSON `null` if you do not have a response. You may
  also include responses for notice DOIs to check links in both directions.

The CLI takes the inventory and manifest paths in that order and prints JSON to
stdout. It does not download anything or execute any input. A notice seen through
a reciprocal link can be reported even when the original work's own snapshot is
missing or invalid; check the separate `snapshot` field. Events are merged only
when original DOI, notice DOI, normalized type, and date match exactly. Different
date precision or conflicting metadata stays visible rather than being guessed.
A valid work record without matching links is labeled `no_notice_in_snapshot`,
not “clear.” A missing, mismatched, or malformed record never counts as checked.
Metadata can lag or be incomplete; confirm consequential decisions with the publisher.

## Move checked references into a manuscript

A label such as S1 is local to one review. It is not a stable manuscript key.
The bibliography handoff accepts explicitly selected review labels and locally
saved CSL JSON. It writes one bibliography entry per normalized DOI, plus a
review-to-citation map you can use when editing a manuscript.

```sh
python3 bibliography.py examples/bibliography/selection.json examples/bibliography/saved-csl.json references-demo
pandoc examples/bibliography/manuscript.md --citeproc --bibliography=references-demo/references.json -t plain
```

Pandoc is optional for the export; it is used to render the example manuscript.
Here two selections point to one
[Störmer–Verlet article](https://www.cambridge.org/core/journals/acta-numerica/article/abs/geometric-numerical-integration-illustrated-by-the-stormerverlet-method/E55395D5DD7A4E0526D10EA74DA6C46B).
The demonstration's review inventories and excerpt flags are synthetic; the
bibliographic fields come from the publisher. After rendering, there should be
two in-text citations and one bibliography entry. A deliberately unknown
selection (S9) remains in the map but does not become a reference.

- In the selection JSON, `reviews` maps each of your own short labels to an
  inventory JSON object (copy in the contents of `inventory.json` emitted by
  Bridge). `select` is an ordered list of objects with `review` and `source`
  fields, e.g. `{"review":"oscillator","source":"S1"}`. No linked files are read.
- The metadata input is an array of saved CSL JSON records with DOI, title and
  type. You can obtain these independently, for example using
  [Crossref content negotiation](https://www.crossref.org/documentation/retrieve-metadata/content-negotiation/).
  This program does not fetch anything or invent missing metadata.
- The destination directory must be new. `references.json` is the exported CSL
  bibliography. `citation-map.json` reports each selected label, any recorded
  excerpt flag, and a copyable Pandoc citation such as
  `[@doi-2c77b88d27d907ff053e]` when export succeeded.
- Unknown labels, invalid DOIs, missing or conflicting metadata, and title
  disagreements need review. They do not get citations. Cite keys are derived
  from normalized DOI rather than review name, title or selection order.

These outputs do not modify your manuscript or reviews. Metadata agreement does
not prove a claim, and an excerpt flag does not mean a quotation was verified.
Use the separate notice audit and check the underlying paper as needed.
