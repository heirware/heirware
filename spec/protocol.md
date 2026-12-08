# Release protocol — outline (v0.1)

> Outline only. Implemented by the registry in Fellowship Q1 (2027).

## States

```
ACTIVE → SUSPECT → GRACE → VOTING → RELEASED → WINDOW → CLOSED
            ↑         │
            └─ maker proves life (signed with signing key or offline recovery key) → ACTIVE
```

- **ACTIVE:** heartbeats arrive (signed by `maker.signing_key`) at least every `triggers.heartbeat_days`.
- **SUSPECT:** a trigger fires: missed heartbeat, domain expired (RDAP), company dissolved (Companies House, CAC), app removed from stores.
- **GRACE:** `triggers.grace_days` (≥ 7). The maker is contacted and can cancel by proving life. Guardians are notified.
- **VOTING:** guardians sign votes. `threshold` votes → release.
- **Planned shutdown:** the maker MAY start a release directly (skips SUSPECT/GRACE).
- **RELEASED:** shares are combined, code is published under `licence_on_release`, users are notified, and a guardian-signed **successor pointer** MAY tell installed apps where the new host is (users must confirm before an app switches server).
- **WINDOW:** users retrieve their packages for `export_window_days`.
- **CLOSED:** user packages are deleted; the released code stays public.

## Open questions for co-design

- Who notifies users when the maker's own email system is gone? (Registry-held contacts, opt-in.)
- How guardians are replaced when one disappears (re-seal with a new set).
- Legal standing of `no_data_sale` against a liquidator.
