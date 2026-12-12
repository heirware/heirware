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
2. Create an R2 API token with **Object Read & Write** on that bucket only. (The CLI needs read access to check that nothing is overwritten.) R2 tokens can't be made write-only, so it's the bucket lock, not the token, that stops anyone, including an attacker with this token, from deleting or overwriting escrow.
3. Create a Backblaze B2 bucket in the EU region with **Object Lock** as a mirror at a different company; `heirware mirror` copies R2 to it (built-in replication comes with the escrow node). An attacker who takes over your Cloudflare account could remove the R2 lock rule, but not B2's.
4. Put each store's settings in its own private file (`chmod 600`), outside the repo, and pass it with `--env`:

```sh
# ~/.config/heirware/r2.env
HEIRWARE_S3_ENDPOINT=https://<account-id>.eu.r2.cloudflarestorage.com
HEIRWARE_S3_REGION=auto
AWS_ACCESS_KEY_ID=…
AWS_SECRET_ACCESS_KEY=…

# ~/.config/heirware/b2.env
HEIRWARE_S3_ENDPOINT=https://s3.eu-central-003.backblazeb2.com
HEIRWARE_S3_REGION=eu-central-003
AWS_ACCESS_KEY_ID=…
AWS_SECRET_ACCESS_KEY=…
```

Without `--env`, the CLI reads the same variables from the environment.

> **Tip:** on the Cloudflare dashboard, the bucket "location hint" (e.g. Western Europe) is not a jurisdiction. If the dashboard doesn't offer **Specify jurisdiction**, create the bucket with `npx wrangler r2 bucket create <name> --jurisdiction eu`. An EU-jurisdiction bucket is only reachable through the `.eu.` endpoint.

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
heirware seal --bundle bundle.tar.gz --to s3://my-heirware-escrow/my-app-prefix \
  --signing-key ~/.heirware/keys/my-app/maker.signing.heirware-key.json --env ~/.config/heirware/r2.env
heirware verify --from s3://my-heirware-escrow/my-app-prefix --will-id my-app --will heirware.json --env ~/.config/heirware/r2.env
heirware mirror --from s3://my-heirware-escrow/my-app-prefix --from-env ~/.config/heirware/r2.env \
  --to s3://my-heirware-mirror/my-app-prefix --to-env ~/.config/heirware/b2.env --will-id my-app
```

- `.env` files, keys and certificates are never bundled. Add other private files to `.heirwareignore`.
- **Every seal is signed with your signing key.** Keep that key off the app's servers (seal from a protected CI secret or your own machine): anyone holding it can sign bundles in your name.
- `--will heirware.json` (or the URL of your published will) pins the key that `verify`, `release` and `recover` trust. Bundles signed by any other key are skipped and reported as possible fakes.
- `mirror` copies anything missing to the second provider, reads every copy back to check it, and never overwrites. Run it after each seal (or on a schedule). `verify` exits with an error if anyone added files on top of escrow, so it also works as a monitor.

## 5. Nightly database snapshots (for you alone)

Bundles hold code. To get your **data** back after a hack, also send a nightly database dump to escrow. It is locked to your offline recovery key only: guardians can't open it and it is never released.

```sh
# e.g. a nightly cron job or CI schedule (MySQL shown; pg_dump works the same way)
mysqldump --single-transaction my_app | \
  heirware snapshot create --file - --will heirware.json --to s3://my-heirware-escrow \
    --env ~/.config/heirware/r2.env --signing-key maker.signing.heirware-key.json --label nightly

heirware snapshot list --from s3://my-heirware-escrow --will-id my-app --will heirware.json --env ~/.config/heirware/r2.env
```

- The dump is encrypted as it streams in; nothing readable is written to disk.
- Run `heirware mirror` afterwards so the snapshot is on both providers.
- Snapshots signed by any key other than yours are skipped and reported, so an attacker with your upload key can't slip in a doctored database.

## 6. Practise both lifelines (on staging)

```sh
# Hacked: you alone, with the offline key
heirware recover --from s3://my-heirware-escrow --will-id my-app --will heirware.json \
  --recovery-key /path/offline/maker.maker-recovery.heirware-key.json --out ./restored
heirware snapshot open --from s3://my-heirware-escrow --will-id my-app --will heirware.json \
  --recovery-key /path/offline/maker.maker-recovery.heirware-key.json \
  --before 2026-12-11T22:00:00Z --out ./restored-db.sql      # the newest snapshot before the breach
heirware restore ./restored --run --after-hack

# Dead: any 3 guardians
heirware release --from s3://my-heirware-escrow --will-id my-app --will https://my-app.example/.well-known/heirware.json \
  --guardian-key g1.guardian.heirware-key.json --guardian-key g3.guardian.heirware-key.json \
  --guardian-key g5.guardian.heirware-key.json --out ./released
```

## 7. Users' data

Until the SDKs land (Phase 1), export per-user data from a script:

```sh
heirware user keygen                       # a test user's 24 words + public key
heirware user export --to s3://my-heirware-escrow --will-id my-app --recipient age1pq1… --data user-123.json
heirware user open --from s3://my-heirware-escrow --will-id my-app --words "…24 words…"
```
