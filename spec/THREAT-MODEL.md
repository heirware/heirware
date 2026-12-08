# Threat model — v0.1

| Threat | Mitigation |
|---|---|
| Attacker fakes a death (DNS hijack, fake dissolution) to force a release | Multiple independent triggers; grace period where the maker can prove life; guardian quorum vote |
| Maker pressures guardians never to release | Any `threshold` of the guardians is enough; guardians from different organisations and countries; public log of votes (registry, Q1) |
| Guardians collude to release early | Releases code only: user packages are encrypted to users; quorum of independent parties; signed, logged votes |
| Malicious successor pointer redirects users to an attacker's server | Pointer must be signed by the guardian quorum **and** confirmed by the user in the app |
| Escrow node breach | Nodes hold only ciphertext; user packages sit under opaque handles |
| Attacker with the maker's cloud credentials tries to wipe escrow | Escrow on other providers; upload-only credentials; write-once objects with bucket/object locks |
| A hack made to look like a death (attacker stops heartbeats) | Grace period; maker proves life with the offline recovery key; guardians vote |
| Maker's offline recovery key stolen | Kept offline/hardware; rotate (future bundles use the new key); old snapshots expire |
| Backdoor planted before a bundle | Every bundle kept and timestamped; restore from before the breach; provenance attestations (v0.2) |
| User loses their 24 words | Clear warnings at enrolment; optional second recipient (v0.2) |
| Empty or broken bundle | Restore-test in CI before sealing (v0.2 GitHub Action); manifest re-hash on every open; drills |
| Released image contains malware | Provenance links images to source commits; restore in sandboxed containers |
| Secrets leak through a bundle | Secret files excluded by default (tested); production secrets re-created by whoever restores |
| Wrong or tampered shares | Key commitment checked after combining; shares bound to a bundle id |
| Future quantum computers decrypt old escrow ("harvest now, decrypt later") | Post-quantum hybrid keys (ML-KEM-768 + X25519) for all encryption |
| Liquidator sells user data anyway | Public, signed `no_data_sale` commitment; legal review and policy work (2027–28) |
