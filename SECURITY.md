# Security policy

Heirware protects people's data and the ability to bring software back after a company dies or is hacked. We take security reports seriously.

## Reporting a vulnerability

Please **do not open a public issue**. Report privately through GitHub's
[private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)
on this repository, or email **security@heirware.org**.

We aim to acknowledge reports within 3 working days.

## Scope

Especially welcome: flaws in the release protocol (a release without a guardian quorum, a blocked release, a false-death trigger), key handling, share splitting, bundle integrity, and anything that lets an escrow node, guardian or registry read user data.

## Design principles

- Only audited cryptographic libraries: [age](https://age-encryption.org) (post-quantum hybrid keys), [shamir-secret-sharing](https://github.com/privy-io/shamir-secret-sharing), [@noble/curves](https://github.com/paulmillr/noble-curves). No home-made cryptography.
- No single party can release, block or read (see [spec/THREAT-MODEL.md](spec/THREAT-MODEL.md)).
- Phase 0 code has **not** had an independent security review yet. One is planned before v1.0. Do not rely on it for production data yet.
