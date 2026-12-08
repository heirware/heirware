# Publish a will for your app

This walks through protecting a real app (example: a FastAPI + MySQL backend with a Flutter client). **Do your first run on a staging copy with test users, never on production.**

## 1. Keys

```sh
# Maker signing key (signs the will and, later, heartbeats). Keep it in CI secrets.
heirware keygen signing --id maker --out ~/.heirware/keys/my-app

# Maker OFFLINE recovery key (for hacks). Write down the 24 words, then move the file offline.
heirware keygen maker-recovery --id maker --out ~/.heirware/keys/my-app --words
```

Ask **five independent guardians** (e.g. a user representative, a library or nonprofit, a peer developer) to each run:

```sh
heirware keygen guardian --id city-library --name "City library" --kind library --out ~/heirware-guardian
```

They keep their key file secret and send you only their `*.guardian-card.json`.

## 2. Escrow storage (Cloudflare R2 + Backblaze B2)

1. Create an R2 bucket with **EU jurisdiction**, and add a **bucket lock** rule (e.g. retain 400 days).
2. Create an R2 API token with **Object Read & Write** on that bucket only. For CI, prefer a token that can't delete.
3. Create a Backblaze B2 bucket in the EU region with **Object Lock** as a mirror (sync from R2 for now; built-in replication comes with the escrow node).
4. Set:

```sh
export HEIRWARE_S3_ENDPOINT=https://<account-id>.eu.r2.cloudflarestorage.com
export AWS_ACCESS_KEY_ID=…
export AWS_SECRET_ACCESS_KEY=…
```

## 3. Write, sign and publish the will

```sh
heirware init --id my-app --maker "My Company Ltd" --jurisdiction GB --companies-house 12345678 \
  --contact will@my-app.example --app-name "My App" --kind web --url https://my-app.example \
  --signing-key ~/.heirware/keys/my-app/maker.signing.heirware-key.json \
  --recovery-key ~/.heirware/keys/my-app/maker.maker-recovery.heirware-key.json \
  --guardian-card g1.guardian-card.json --guardian-card g2.guardian-card.json --guardian-card g3.guardian-card.json \
  --guardian-card g4.guardian-card.json --guardian-card g5.guardian-card.json \
  --escrow s3://my-heirware-escrow/my-app --escrow s3://my-heirware-mirror/my-app \
  --domain my-app.example
```

Edit `heirware.json` to list outside **dependencies** (payments, email, AI APIs) and how a successor can replace them. Then:

```sh
heirware sign --key ~/.heirware/keys/my-app/maker.signing.heirware-key.json
heirware validate
```

Serve the signed file at `https://<your-domain>/.well-known/heirware.json`.

## 4. Seal a release

```sh
git status   # commit first: clean commits make reproducible bundles
heirware bundle --src . --image my-app-api:1.4.0 --docs ./codearchy-docs --out bundle.tar.gz
heirware seal --bundle bundle.tar.gz --to s3://my-heirware-escrow
heirware verify --from s3://my-heirware-escrow --will-id my-app
```

`.env` files, keys and certificates are never bundled. Add other private files to `.heirwareignore`.

## 5. Practise both lifelines (on staging)

```sh
# Hacked: you alone, with the offline key
heirware recover --from s3://my-heirware-escrow --will-id my-app \
  --recovery-key /path/offline/maker.maker-recovery.heirware-key.json --out ./restored
heirware restore ./restored --run --after-hack

# Dead: any 3 guardians
heirware release --from s3://my-heirware-escrow --will-id my-app \
  --guardian-key g1.guardian.heirware-key.json --guardian-key g3.guardian.heirware-key.json \
  --guardian-key g5.guardian.heirware-key.json --out ./released
```

## 6. Users' data

Until the SDKs land (Phase 1), export per-user data from a script:

```sh
heirware user keygen                       # a test user's 24 words + public key
heirware user export --to s3://my-heirware-escrow --will-id my-app --recipient age1pq1… --data user-123.json
heirware user open --from s3://my-heirware-escrow --will-id my-app --words "…24 words…"
```
