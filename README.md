# PaperTrail Bridge

**Audit saved DeepSeek and Kimi research drafts without another model request.**

PaperTrail Bridge is a Python 3.9+ adapter from [Deep Brain Research](https://github.com/DamienHarry/deep-brain-research) review JSON to [Duet Evidence](https://github.com/DamienHarry/duet-evidence) offline replay. It preserves the question and nonempty excerpts, and keeps drafts separate from peer critiques. It has no external dependencies and does not use the network.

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
