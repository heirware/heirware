/**
 * Maker snapshots: the data half of recovery mode.
 *
 *   mysqldump … | heirware snapshot create --file - --to s3://… --signing-key …
 *   heirware snapshot open --from s3://… --will-id my-app --recovery-key … --before 2026-12-12T09:00Z --out db.sql
 *
 * A snapshot is encrypted ONLY to the maker's offline recovery key: guardians
 * can't open it and it is never released. It is signed by the maker, so a fake
 * snapshot planted by someone with an upload key is skipped.
 */
import { createReadStream } from "node:fs";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { checkWill, newBundleId, signSnapshot, type SnapshotRecord, type Will } from "@heirware/core";
import { decryptFile, encryptStreamToFile } from "../lib/bundle-io.js";
import { inspectSnapshot, loadTrustedWill, selectSnapshot } from "../lib/trust.js";
import { readJson, sha256File } from "../util/fsx.js";
import { loadEncryptionKey, loadKey } from "../util/keyfile.js";
import { info, ok, warn } from "../util/log.js";
import { layout, openStore, type EscrowStore } from "../util/store.js";

const human = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

function alerts(store: EscrowStore) {
  for (const a of store.alerts()) warn(`POSSIBLE TAMPERING: ${a}`);
}

export async function snapshotCreate(opts: {
  will: string;
  file: string;
  to: string;
  signingKey: string;
  label?: string;
  env?: string;
  snapshotId?: string;
}): Promise<SnapshotRecord> {
  const will = await readJson<Will>(opts.will);
  const report = checkWill(will);
  if (!report.valid) throw new Error(`Will is not valid:\n  ${report.errors.join("\n  ")}`);
  const recipient = will.maker.recovery_recipient;
  if (!will.commitments.recovery_mode || !recipient) {
    throw new Error("Snapshots need recovery mode: create the will with --recovery-key (the maker's offline key)");
  }
  const signing = await loadKey(opts.signingKey, "signing");
  if (signing.public_key !== will.maker.signing_key) throw new Error(`${opts.signingKey} is not the maker's signing key named in the will`);

  const input = (opts.file === "-" ? Readable.toWeb(process.stdin) : Readable.toWeb(createReadStream(resolve(opts.file)))) as ReadableStream<Uint8Array>;
  const id = opts.snapshotId ?? newBundleId();
  const work = await mkdtemp(join(tmpdir(), "heirware-snapshot-"));
  try {
    const cipher = join(work, "snapshot.age");
    const h = await encryptStreamToFile(input, cipher, [recipient]);
    if (h.plaintextBytes === 0) throw new Error("The snapshot is empty (did the dump command fail?)");
    const record = signSnapshot(
      {
        heirware_snapshot: "0.1",
        will_id: will.id,
        snapshot_id: id,
        created_at: new Date().toISOString(),
        ...(opts.label ? { label: opts.label } : {}),
        plaintext_sha256: h.plaintextSha256,
        plaintext_bytes: h.plaintextBytes,
        ciphertext_sha256: h.ciphertextSha256,
        recipient,
        storage: { snapshot: layout.snapshot(will.id, id) },
      },
      signing.secret_key,
    );
    const store = openStore(opts.to, { env: opts.env });
    await store.putFile(record.storage.snapshot, cipher);
    await store.putBytes(layout.snapshotRecord(will.id, id), JSON.stringify(record, null, 2)); // record last
    ok(`Snapshot ${id} (${human(h.plaintextBytes)}) sealed into ${opts.to}, signed by the maker`);
    info("Only the maker's OFFLINE recovery key can open it. Guardians can't, and it is never released.");
    return record;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

export async function snapshotList(opts: { from: string; willId: string; will?: string; env?: string }) {
  const store = openStore(opts.from, { env: opts.env });
  const ids = await store.listDirs(layout.snapshots(opts.willId));
  if (!ids.length) {
    warn("No snapshots found");
    return;
  }
  const makerKey = opts.will ? (await loadTrustedWill(opts.will, opts.willId)).maker.signing_key : null;
  for (const id of ids) {
    const s = await inspectSnapshot(store, opts.willId, id);
    const line =
      s.state === "signed"
        ? `${s.record.created_at}  ${human(s.record.plaintext_bytes).padStart(9)}  ${
            makerKey && s.key !== makerKey ? `NOT the maker's key (${s.key.slice(0, 16)}…): possible fake` : `signed${makerKey ? " by the maker" : ` by ${s.key.slice(0, 16)}…`}`
          }${s.record.label ? `  "${s.record.label}"` : ""}`
        : s.state === "unsigned"
          ? "UNSIGNED: never opened"
          : `BAD: ${s.reason}`;
    console.log(`${id}  ${line}`);
  }
  alerts(store);
}

export async function snapshotOpen(opts: {
  from: string;
  willId: string;
  recoveryKey: string;
  out: string;
  snapshot?: string;
  before?: string;
  will?: string;
  env?: string;
}): Promise<SnapshotRecord> {
  const key = await loadEncryptionKey(opts.recoveryKey);
  if (key.kind !== "maker-recovery") throw new Error(`${opts.recoveryKey} is not a maker-recovery key`);
  let before: Date | undefined;
  if (opts.before) {
    before = new Date(opts.before);
    if (Number.isNaN(before.getTime())) throw new Error(`--before "${opts.before}" is not a date/time (use ISO 8601, e.g. 2026-12-12T09:00:00Z)`);
  }
  const store = openStore(opts.from, { env: opts.env });
  const trustedWill = opts.will ? await loadTrustedWill(opts.will, opts.willId) : undefined;
  const sel = await selectSnapshot(store, opts.willId, { snapshot: opts.snapshot, before, trustedWill });
  if (sel.keySource === "will") ok(`Checked against the maker's key from the will you gave (${sel.makerKey!.slice(0, 16)}…)`);
  else if (sel.keySource === "escrow") info(`Every signed snapshot uses one maker key (${sel.makerKey!.slice(0, 16)}…). Pass --will <published will> to pin it.`);
  for (const s of sel.skipped) warn(`Skipped ${s}`);
  const r = sel.record;
  info(`Opening snapshot ${r.snapshot_id}, taken ${r.created_at}${r.label ? ` ("${r.label}")` : ""}`);

  const work = await mkdtemp(join(tmpdir(), "heirware-snapshot-"));
  try {
    const cipher = join(work, "snapshot.age");
    await store.getToFile(layout.snapshot(opts.willId, r.snapshot_id), cipher);
    if ((await sha256File(cipher)) !== r.ciphertext_sha256) throw new Error("Escrowed snapshot does not match its signed record (tampered or corrupted)");
    const out = resolve(opts.out);
    await writeFile(out, "", { mode: 0o600 }); // a full database: never world-readable, not even briefly
    const plain = await decryptFile(cipher, out, [key.identity]);
    await chmod(out, 0o600);
    if (plain !== r.plaintext_sha256) {
      await rm(out, { force: true });
      throw new Error("Decrypted snapshot does not match its signed record");
    }
    ok(`Snapshot opened with the maker's offline recovery key: ${human(r.plaintext_bytes)} written to ${opts.out} (readable only by you)`);
    alerts(store);
    return r;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
