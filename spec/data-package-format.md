# Per-user data packages — v0.1 (draft)

Each user's data is exported regularly by the app (the SDKs automate this from v0.2) and encrypted **to that user's own key**. Nobody else, not the maker, guardians, escrow nodes or Heirware, can read it.

## Keys and recovery words

- Each user has a post-quantum age key. Its 32-byte seed is shown to the user as **24 BIP-39 words** (English wordlist).
- The app only ever receives the user's **public** key (`age1pq1…`).
- If a user loses their words, their escrowed package cannot be opened. Apps MUST say this clearly when enrolling users. (An optional second recipient, such as a trusted person, is planned for v0.2.)

## Package

```json
{
  "heirware_user_package": "0.1",
  "will_id": "notes-app",
  "exported_at": "2026-12-08T07:23:11.690Z",
  "data": { "…": "app data in documented open formats" },
  "schema": { "…": "optional JSON Schema describing data" }
}
```

## Where it's stored

```
<will-id>/users/<handle>/<export-stamp>/package.age
handle = SHA-256("heirware-user-handle-v1:" + user_public_key)
```

The handle is derived only from the user's public key, so escrow never learns who the user is. To open their data, a user enters their 24 words; the tool derives the key, computes the handle, downloads the newest package and decrypts it **on the user's own device**.

```sh
heirware user open --from s3://… --will-id notes-app --words "word1 word2 … word24"
```

When a user deletes their account, the app MUST delete their escrowed packages too.
