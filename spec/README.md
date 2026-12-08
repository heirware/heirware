# Heirware specification — v0.1 (draft)

> **Status:** working draft, December 2026. Expect breaking changes until v0.5, which will be co-designed in public with builders and user representatives. Licence: [CC BY 4.0](LICENSE).

Heirware is an open standard for one promise: **if the company behind an app dies, its users get their data back inside a working app, and the code, docs and keys are released.** The same escrow also lets the company itself recover after a hack.

| Document | What it defines | Status |
|---|---|---|
| [will.md](will.md) + [will.schema.json](will.schema.json) | The Heirware Will: a signed, machine-readable promise published at `/.well-known/heirware.json` | v0.1 draft |
| [bundle-format.md](bundle-format.md) | What goes into an escrowed code bundle, the manifest, sealing, and the escrow layout | v0.1 draft |
| [recovery.md](recovery.md) | Recovery mode: the maker's offline key for hacks and disasters | v0.1 draft |
| [data-package-format.md](data-package-format.md) | Per-user data packages, opened with 24 recovery words | v0.1 draft |
| [protocol.md](protocol.md) | Heartbeats, triggers, grace period, guardian votes, release, retrieval window | outline |
| [THREAT-MODEL.md](THREAT-MODEL.md) | What can go wrong and how the design answers it | v0.1 |
| `test-vectors/` | Known-answer tests for other implementations | planned (v0.2) |

The key words "MUST", "SHOULD" and "MAY" are used as in RFC 2119.

## The two rules

1. **No single party can release, block or read.** The maker can't block a release (keys are with guardians), one guardian can't release (threshold), escrow nodes can't read (everything is encrypted), and nobody but each user can read that user's data.
2. **Nothing depends on Heirware staying alive.** The spec and tools are open source, guardians hold keys independently, and any escrow node can serve a release.
