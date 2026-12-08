# Recovery mode — v0.1 (draft)

**One escrow, two lifelines:** if the maker is hacked, the maker gets the app back; if the maker dies, the users get it back.

| | Death (users' lifeline) | Hack or disaster (maker's lifeline) |
|---|---|---|
| Who unlocks | A guardian quorum (`threshold` of `guardians`) | The maker alone, with the **offline recovery key** |
| What's restored | Code (released publicly) + each user's own data package | Code from a chosen bundle **before the breach** (+ maker snapshots, v0.2) |
| Command | `heirware release` | `heirware recover --bundle <id before the breach>` |

## The offline recovery key

- A post-quantum age identity created with `heirware keygen maker-recovery --words`. Its secret half MUST NOT be stored on any server, CI system or cloud account the app runs on: paper (24 words), a hardware key, or an offline password manager.
- Only its public half (`maker.recovery_recipient`) appears in the will.
- It MUST be different from every guardian key.

## Why escrow survives a hack

- Escrow lives with providers **other than** the app's own cloud.
- The maker's servers and CI hold **upload-only** credentials; escrow is write-once with bucket/object locks. An attacker who takes over the company's cloud account can add junk but cannot delete or overwrite sealed bundles.
- Every bundle is timestamped and kept, so the maker can restore from a point before the attacker got in.

## Limits (be honest about them)

- It's recovery, not prevention: it does not stop a breach and does not un-steal data.
- Data newer than the last bundle or snapshot is lost.
- A backdoor planted *before* a bundle is in that bundle: restore from an earlier one (provenance attestations, v0.2, help find it).
- Production secrets are never bundled: after a hack, **rotate every secret** (`heirware restore --after-hack` prints a checklist).

## Planned (v0.2): maker snapshots

Optional nightly full-database dumps encrypted **only** to the maker's recovery key, kept as restore points (e.g. 30 daily + 12 monthly) under bucket locks. Separate from per-user packages, which only users can open.

## Real cases

- **Code Spaces (2014)** shut down within days after an attacker took over its AWS console and deleted its servers *and* the backups kept in the same account.
- **UniSuper (2024)** survived Google Cloud deleting its private cloud only because it kept backups with another provider.
