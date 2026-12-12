# Recovery mode — v0.2 (draft)

**One escrow, two lifelines:** if the maker is hacked, the maker gets the app back; if the maker dies, the users get it back.

| | Death (users' lifeline) | Hack or disaster (maker's lifeline) |
|---|---|---|
| Who unlocks | A guardian quorum (`threshold` of `guardians`) | The maker alone, with the **offline recovery key** |
| What's restored | Code (released publicly) + each user's own data package | Code from a chosen bundle **before the breach** + the database from a maker snapshot taken before it |
| Command | `heirware release` | `heirware recover --bundle <id>` + `heirware snapshot open --before <time>` |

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

## Maker snapshots

A maker snapshot is a full database dump (or any file) kept for the maker's lifeline only.

- It is encrypted with age to **exactly one** recipient: `maker.recovery_recipient`. Guardians can't open it, it is never released, and users' own packages stay separate (only users can open those).
- Tools MUST refuse to create a snapshot when recovery mode is off, and MUST refuse an empty dump.
- The dump is encrypted as it streams in (it can come from a pipe), so the plaintext never touches the disk; only ciphertext is staged before upload.
- The ciphertext is uploaded first, then the snapshot record, so a record never points at a missing file.

### Snapshot record (`snapshot.json`)

```json
{
  "heirware_snapshot": "0.1",
  "will_id": "my-app",
  "snapshot_id": "20261212T020000Z-1a2b3c4d",
  "created_at": "2026-12-12T02:00:00.123Z",
  "label": "nightly",
  "plaintext_sha256": "…",
  "plaintext_bytes": 48213344,
  "ciphertext_sha256": "…",
  "recipient": "age1pq1…",
  "storage": { "snapshot": "my-app/snapshots/20261212T020000Z-1a2b3c4d/snapshot.age" },
  "signature": { "alg": "ed25519", "key": "ed25519:…", "value": "…" }
}
```

- The signature is Ed25519 over `heirware-snapshot-v1:` followed by the RFC 8785 canonical JSON of the record without `signature`. The prefix keeps a snapshot signature from ever being accepted as a seal signature, and the other way round.
- The signing key MUST be the maker's will key. Tools find it the same way as for bundles: from the will given with `--will`, otherwise the single key that signs every item in escrow. If items are signed by different keys and no will was given, tools MUST stop.

### Opening a snapshot

Tools MUST:

1. skip (and report) any snapshot that is unsigned, signed by a key other than the maker's, or locked to a recipient other than the maker's recovery key from the will. Unsigned snapshots are never opened: there is no opt-in;
2. choose the newest remaining snapshot by its **signed** `created_at`, or the newest taken strictly before `--before`, or the one named with `--snapshot`;
3. check `ciphertext_sha256` before decrypting and `plaintext_sha256` and `plaintext_bytes` after;
4. write the dump to a file readable only by the person restoring it (mode 0600).

Every suspicious item is reported, wherever it sorts, so a planted fake is noticed even when an older genuine snapshot is opened.

```sh
mysqldump --single-transaction my_app | \
  heirware snapshot create --file - --to s3://my-escrow --signing-key maker.signing.heirware-key.json --label nightly
heirware snapshot list --from s3://my-escrow --will-id my-app --will heirware.json
heirware snapshot open --from s3://my-escrow --will-id my-app --will heirware.json \
  --recovery-key /offline/maker.maker-recovery.heirware-key.json --before 2026-12-11T22:00:00Z --out db.sql
```

### Planned

- Retention (e.g. 30 daily + 12 monthly restore points), using lock periods rather than deletes.

## Real cases

- **Code Spaces (2014)** shut down within days after an attacker took over its AWS console and deleted its servers *and* the backups kept in the same account.
- **UniSuper (2024)** survived Google Cloud deleting its private cloud only because it kept backups with another provider.
