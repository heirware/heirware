# @heirware/core

Building blocks of the [Heirware](https://github.com/heirware/heirware) standard:

- **Wills:** JSON Schema validation, extra rule checks, Ed25519 signing over RFC 8785 canonical JSON.
- **Keys:** post-quantum hybrid age keys (ML-KEM-768 + X25519); 24-word recovery phrases (BIP-39) for user keys.
- **Envelopes:** encrypt to several recipients at once (bytes or streams).
- **Threshold:** Shamir k-of-n key splitting with per-guardian encrypted share documents and key commitments.
- **Seal planning** and **per-user data packages** with opaque storage handles.

Uses only audited libraries: `age-encryption`, `shamir-secret-sharing`, `@noble/curves`, `@noble/hashes`, `@scure/bip39`, `@scure/base`.

Licence: Apache-2.0.
