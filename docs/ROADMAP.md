# Roadmap

## Phase 0 — prototype (December 2026) ✅ in progress

- Spec v0.1: will, bundle format, recovery mode, user packages, threat model
- `@heirware/core`: will schema + Ed25519 signing, post-quantum age envelopes, Shamir k-of-n, user packages with 24 recovery words
- `heirware` CLI: keygen, init, sign, validate, bundle, seal, verify, list, mirror, release, recover, restore, snapshot create/list/open, user keygen/export/open, drill
- Escrow on local folders and S3-protocol stores (Cloudflare R2, Backblaze B2); write-once; tested for real on R2 (EU jurisdiction) and B2 (EU)
- Seal records signed by the maker, so fake bundles planted by someone with an upload key are skipped; originals read on versioned buckets, with tampering alerts
- `heirware mirror`: copy escrow to a second provider and check every copy
- Maker snapshots: signed database dumps locked to the maker's offline recovery key, opened from before a breach with `--before`
- Fire drill in CI: hack (with a planted fake bundle and fake snapshot) → recover code and data, death → release, user opens their data

## Phase 1 — hardening (January–May 2027)

- GitHub Action: bundle → restore-test → Sigstore attestation → seal → upload
- SDKs (JS, Python) for scheduled per-user exports
- Web data viewer (decrypts in the browser with 24 words)
- First real pilots on staging copies

## 2027–28

- **Q1:** spec v0.5 co-designed in public with builders and user representatives; registry + escrow node; triggers (heartbeat, domain, Companies House); guardian voting; planned-shutdown path; snapshot retention (daily + monthly restore points)
- **Q2:** Flutter SDK (recovery words, server switch after a signed successor pointer); local-first/desktop apps; browser extension + MCP server ("does this app have a will?"); live fire drill at MozFest
- **Q3:** 20+ pilots; successor-host import flow; app-store and CAC triggers; independent security review; Rust crate
- **Q4:** spec v1.0 + test vectors; policy brief (EU, UK, Nigeria); partner escrow nodes; Heirware publishes its own will; hand the standard to a neutral steward
