# Threat model — v0.1

| Threat | Mitigation |
|---|---|
| Attacker fakes a death (DNS hijack, fake dissolution) to force a release | Multiple independent triggers; grace period where the maker can prove life; guardian quorum vote |
| Maker pressures guardians never to release | Any `threshold` of the guardians is enough; guardians from different organisations and countries; public log of votes (registry, Q1) |
| Guardians collude to release early | Releases code only: user packages are encrypted to users; quorum of independent parties; signed, logged votes |
| Malicious successor pointer redirects users to an attacker's server | Pointer must be signed by the guardian quorum **and** confirmed by the user in the app |
| Escrow node breach | Nodes hold only ciphertext; user packages sit under opaque handles |
| Attacker with the maker's cloud credentials tries to wipe escrow | Escrow on other providers; write-once objects with bucket/object locks; a second provider (`mirror`) in case one account is taken over |
| Attacker with an escrow upload key plants a fake, newer bundle (e.g. a backdoored build), encrypted to the real, public guardian and recovery keys | Seal records are signed by the maker; tools trust only the signing key from the maker's published will, skip bundles signed by any other key, and stop if escrow holds bundles signed by different keys |
| Attacker overwrites or hides files on a versioned bucket (newer versions, delete markers) | Tools read the oldest (original) version, list versions so hidden files are still found, and report the change; `verify` fails so monitoring notices |
| A genuine seal record is copied into another bundle folder, or a stored will/share is swapped | The signature covers `bundle_id`, `will_id`, and hashes of the stored will and shares |
| Maker's signing key stolen (it signs wills and seals) | Keep it off app servers; seal from a protected CI secret or the maker's machine; a stolen key lets an attacker add fakes, but never delete or change existing bundles; rotate the key in the published will (registry key history, Q1) |
| A hack made to look like a death (attacker stops heartbeats) | Grace period; maker proves life with the offline recovery key; guardians vote |
| Attacker with an escrow upload key plants a fake, newer maker snapshot (e.g. a database with an admin account added) | Snapshot records are signed by the maker with a separate signing prefix; tools skip snapshots that are unsigned, signed by another key, or locked to another recipient, report every one, and check hashes before and after decrypting |
| Attacker reads maker snapshots in escrow | Encrypted only to the maker's offline recovery key (post-quantum hybrid); guardians and escrow providers can't open them |
| Maker's offline recovery key stolen | Kept offline/hardware; rotate (future bundles use the new key); old snapshots expire |
| Backdoor planted before a bundle | Every bundle kept and timestamped; restore from before the breach; provenance attestations (v0.2) |
| User loses their 24 words | Clear warnings at enrolment; optional second recipient (v0.2) |
| Empty or broken bundle | Restore-test in CI before sealing (v0.2 GitHub Action); manifest re-hash on every open; drills |
| Released image contains malware | Provenance links images to source commits; restore in sandboxed containers |
| Secrets leak through a bundle | Secret files excluded by default (tested); production secrets re-created by whoever restores |
| Wrong or tampered shares | Key commitment checked after combining; shares bound to a bundle id |
| Future quantum computers decrypt old escrow ("harvest now, decrypt later") | Post-quantum hybrid keys (ML-KEM-768 + X25519) for all encryption |
| Liquidator sells user data anyway | Public, signed `no_data_sale` commitment; legal review and policy work (2027–28) |
