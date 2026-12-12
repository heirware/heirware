<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo/heirware-logo-on-dark.svg">
    <img src="brand/logo/heirware-logo.svg" alt="Heirware" width="320">
  </picture>
</h1>

**Software and data that outlive the company that made them.**

When a company dies, its users lose their data, their devices and the tools they built their lives around. "Download your data" only works while the company is alive. Heirware is an open standard and toolkit that works when it isn't:

- **A will for your app.** A signed promise at `/.well-known/heirware.json`: users get their data back, user data is never sold with the company's assets, the code converts to an open licence, and a runnable copy is released.
- **Escrow that executes itself.** Every release is bundled (code, Docker images, docs), encrypted, and kept off-site. The key is split among independent **guardians**. When the company dies, any 3 of 5 can release it; nobody alone can.
- **Each user's data, locked to that user.** Users get their own data back with 24 recovery words. Nobody else can read it: not the guardians, not the escrow, not Heirware.
- **A second lifeline: recovery after a hack.** The same escrow is also sealed to the maker's offline recovery key and is write-once, so an attacker who wipes your servers can't wipe escrow. Nightly database snapshots, locked to that key alone, bring the data back from before the breach.

> **One escrow, two lifelines:** if you're hacked, you get your app back; if you die, your users get it back.

**Status:** Phase 0 prototype (December 2026). The spec is a draft and has not had an independent security review yet. Please don't rely on it for production data yet.

## See it work (about a minute)

```sh
pnpm install && pnpm build
node packages/cli/dist/index.js drill
```

The fire drill writes and signs a will, creates five guardians, seals an example app, then plays out both stories:

```
4. HACK: an attacker wipes the server and its backups
  the attacker also planted a NEWER, backdoored bundle and a fake snapshot in escrow, locked to the real guardians and recovery key
! Skipped 20261209T150018Z-4b5cf244: signed by another key (ed25519:h7svPLXh…), NOT the maker: possible fake
✔ Bundle opened with the maker's offline recovery key
✔ All 6 files match the manifest
✔ The fake bundle was ignored: it isn't signed by the maker's key
✔ Snapshot opened with the maker's offline recovery key
   → The maker has the real app back, and all 3 notes from before the breach, without anyone else's help.

5. DEATH: the company is gone
✔ Two guardians alone were refused (Need 3 guardian shares, got 2)
✔ Bundle key rebuilt from 3 guardian shares
   → The app's code is released for anyone to run.

6. A user gets their own data back with their 24 words
   → amaka has their 2 note(s) back. Nobody else could read them.
```

## How it works

```text
 MAKER (alive)                                   ESCROW (R2 + B2, write-once)        AFTER
 App backend ──per-user export──age(user key)──► users/<handle>/…                   ├─ user + 24 words → their data
 CI: bundle → seal ──age(bundle key + maker recovery key)──► bundles/<id>/…           ├─ 3 of 5 guardians → code released
     bundle key ──Shamir 3-of-5──► guardians (each share locked to that guardian)     └─ maker + offline key → recovered after a hack
```

- Encryption: [age](https://age-encryption.org) with **post-quantum hybrid** keys (ML-KEM-768 + X25519), because escrow may sit for years.
- Key splitting: audited [Shamir secret sharing](https://github.com/privy-io/shamir-secret-sharing).
- Signatures: Ed25519 over RFC 8785 canonical JSON.
- Storage: any S3-protocol store. Reference setup: Cloudflare R2 (EU jurisdiction, zero egress, bucket locks) + Backblaze B2 mirror.

## Use it on your app

See **[docs/publish-a-will.md](docs/publish-a-will.md)**. In short:

```sh
heirware keygen signing --id maker
heirware keygen maker-recovery --id maker --words          # keep OFFLINE
# each guardian runs: heirware keygen guardian --id <id> --name … --kind …  and sends you their card
heirware init --id my-app … --guardian-card … --escrow s3://my-escrow/my-app
heirware sign --key .heirware/keys/maker.signing.heirware-key.json
heirware bundle --src . --image my-app:latest --out bundle.tar.gz
heirware seal --bundle bundle.tar.gz --to s3://my-escrow --signing-key .heirware/keys/maker.signing.heirware-key.json
heirware verify --from s3://my-escrow --will-id my-app --will heirware.json
heirware mirror --from s3://my-escrow --from-env r2.env --to s3://my-mirror --to-env b2.env
mysqldump my_app | heirware snapshot create --file - --to s3://my-escrow --signing-key …   # nightly, for you alone
```

## Repository

| Path | What | Status |
|---|---|---|
| [spec/](spec/) | The Heirware standard (CC BY 4.0) | v0.1 draft |
| [packages/core](packages/core) | `@heirware/core`: wills, signing, envelopes, key splitting, user packages | Phase 0 |
| [packages/cli](packages/cli) | `heirware` command | Phase 0 |
| [examples/notes-app](examples/notes-app) | Tiny app used by the drill and CI | Phase 0 |
| packages/action, sdk-js, viewer, checker | GitHub Action, app SDK, data viewer, browser extension + MCP server | planned |
| services/registry, services/node | Public registry + triggers, escrow node | planned |
| sdks/python, flutter, rust | App SDKs | planned |
| [brand/](brand) | Logo, icons, colours and usage guide | v1 |

Roadmap: [docs/ROADMAP.md](docs/ROADMAP.md) · Security: [SECURITY.md](SECURITY.md) · Contributing: [CONTRIBUTING.md](CONTRIBUTING.md)

## Licence

Code: [Apache-2.0](LICENSE). Specification: [CC BY 4.0](spec/LICENSE). The Heirware name and logo aren't covered by either licence; see [brand/README.md](brand/README.md).
