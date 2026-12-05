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
