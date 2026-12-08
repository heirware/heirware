# The Heirware Will — v0.1 (draft)

A **will** is a small JSON document in which a maker (the company or developer behind an app) promises what happens to its users, data, code and keys if it dies. It is signed with the maker's Ed25519 key and published at:

```
https://<app-domain>/.well-known/heirware.json
```

The normative schema is [will.schema.json](will.schema.json) (JSON Schema 2020-12). This page explains it.

## Example

```json
{
  "heirware": "0.1",
  "id": "notes-app",
  "maker": {
    "name": "Example Notes Ltd",
    "jurisdiction": "GB",
    "company_registry": { "registry": "companies_house", "number": "00000000" },
    "contact": "will@example.org",
    "signing_key": "ed25519:…43 chars…",
    "recovery_recipient": "age1pq1…"
  },
  "apps": [{ "id": "web", "name": "Example Notes", "kind": "web", "urls": ["https://notes.example.org"] }],
  "commitments": {
    "export_window_days": 365,
    "no_data_sale": true,
    "licence_on_release": "Apache-2.0",
    "self_host_bundle": true,
    "no_kill_switch": true,
    "recovery_mode": true
  },
  "dependencies": [{ "name": "Stripe", "purpose": "payments", "substitute": "any provider via PAYMENTS_* env vars" }],
  "guardians": [
    { "id": "user-rep-lagos", "name": "User representative (Lagos)", "kind": "user_rep", "recipient": "age1pq1…" },
    { "id": "city-library", "name": "City library", "kind": "library", "recipient": "age1pq1…" },
    { "id": "digital-rights-ngo", "name": "Digital-rights nonprofit", "kind": "nonprofit", "recipient": "age1pq1…" },
    { "id": "peer-developer", "name": "Peer developer", "kind": "developer", "recipient": "age1pq1…" },
    { "id": "user-rep-edinburgh", "name": "User representative (Edinburgh)", "kind": "user_rep", "recipient": "age1pq1…" }
  ],
  "threshold": 3,
  "triggers": { "heartbeat_days": 30, "grace_days": 14, "domains": ["example.org"], "company_registry": true },
  "escrow": [
    { "uri": "s3://heirware-escrow-eu/notes-app", "provider": "cloudflare-r2" },
    { "uri": "s3://heirware-mirror-eu/notes-app", "provider": "backblaze-b2" }
  ],
  "created_at": "2026-12-08T00:00:00Z",
  "signature": { "alg": "ed25519", "key": "ed25519:…", "value": "…" }
}
```

## Fields

| Field | Meaning |
|---|---|
| `heirware` | Spec version, `"0.1"`. |
| `id` | Stable identifier for the will (lowercase, digits, hyphens). |
| `maker` | Who promises. `signing_key` signs the will and heartbeats. `recovery_recipient` is the **public** half of the maker's offline recovery key (see [recovery.md](recovery.md)). `company_registry` lets monitors watch for dissolution (Companies House, Nigeria's CAC, …). |
| `apps` | What the will covers: web, API, mobile, desktop or device apps. |
| `commitments.export_window_days` | Days users can retrieve their data after a release (minimum 30). |
| `commitments.no_data_sale` | MUST be `true`. User data is never sold or transferred as a company asset (the "54gene clause"). |
| `commitments.licence_on_release` | SPDX licence the code converts to when released. |
| `commitments.self_host_bundle` | A runnable bundle is escrowed with each release. |
| `commitments.no_kill_switch` | No licence server or remote switch can disable installed copies. |
| `commitments.recovery_mode` | Bundles are also sealed to the maker's offline recovery key. If `true`, `maker.recovery_recipient` MUST be present. |
| `dependencies` | Outside services the app needs, and how a successor can replace them. |
| `guardians` | At least 3 independent parties, each with their own post-quantum age key (`age1pq1…`). |
| `threshold` | Guardians needed to release (at least 2, at most the number of guardians). |
| `triggers` | Heartbeat interval, grace period (minimum 7 days), and what monitors watch. |
| `escrow` | Where sealed bundles live. SHOULD list at least two providers. |
| `signature` | Ed25519 over the RFC 8785 canonical JSON of the will **without** the `signature` field. `signature.key` MUST equal `maker.signing_key`. |

## Rules beyond the schema

- `threshold` MUST NOT exceed the number of guardians; guardian ids and keys MUST be unique.
- The recovery key MUST NOT be one of the guardians' keys.
- Tools SHOULD warn when: threshold equals the number of guardians (one lost guardian blocks release); fewer than two escrow providers; guardians are all the same kind; keys are not post-quantum.

## Tooling

```sh
heirware keygen signing --id maker
heirware keygen maker-recovery --id maker --words     # keep OFFLINE
heirware keygen guardian --id city-library --name "City library" --kind library   # run BY each guardian
heirware init --id my-app --maker "My Company Ltd" --jurisdiction GB --contact will@example.org \
  --app-name "My App" --signing-key … --recovery-key … --guardian-card … (×5) --escrow s3://…
heirware sign --key .heirware/keys/maker.signing.heirware-key.json
heirware validate
```
