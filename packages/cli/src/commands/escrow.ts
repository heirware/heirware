import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  checkWill, combineShares, openShare, planSeal, signSeal,
  type SealRecord, type ShareDocument, type Will,
} from "@heirware/core";
import { encryptFile, fileSize, openBundle } from "../lib/bundle-io.js";
import { inspectBundle, loadTrustedWill, selectBundle, type Selection } from "../lib/trust.js";
import { buildBundle, verifyExtracted, type Manifest } from "../util/bundle.js";
import { readJson, sha256File } from "../util/fsx.js";
import { loadEncryptionKey, loadKey } from "../util/keyfile.js";
import { fail, info, ok, warn } from "../util/log.js";
import { layout, openStore, type EscrowStore } from "../util/store.js";

const sha256 = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");

/** Options shared by commands that read escrow. */
export interface ReadOpts {
  /** The maker's published will (file or https URL): its signing key is the one trusted. */
  will?: string;
  allowUnsigned?: boolean;
  /** Env file with S3 settings for this store. */
  env?: string;
}

export async function bundleCmd(opts: { will: string; src: string; out: string; image?: string[]; docs?: string }): Promise<Manifest> {
  const will = await readJson<Will>(opts.will);
  const { manifest } = await buildBundle({ willId: will.id, src: resolve(opts.src), outFile: resolve(opts.out), images: opts.image, docs: opts.docs });
  ok(`Bundle written to ${opts.out}`);
  info(`${manifest.files.length} files, source from ${manifest.source.from}${manifest.source.commit ? ` @ ${manifest.source.commit.slice(0, 12)}` : ""}, ${manifest.images.length} image(s)`);
  if (manifest.source.from === "directory") warn("Source was copied from a directory (not a clean git commit): commit first for a reproducible bundle.");
  return manifest;
}

export async function sealCmd(opts: { will: string; bundle: string; to: string; signingKey: string; env?: string; bundleId?: string }): Promise<SealRecord> {
  const will = await readJson<Will>(opts.will);
  const report = checkWill(will);
  if (!report.valid) throw new Error(`Will is not valid:\n  ${report.errors.join("\n  ")}`);
  if (!report.signed) warn("Will is not signed; sealing anyway (fine for drills, not for production).");
  const signing = await loadKey(opts.signingKey, "signing");
  if (signing.public_key !== will.maker.signing_key) {
    throw new Error(`${opts.signingKey} is not the maker's signing key named in the will`);
  }

  const makerRecoveryRecipient = will.commitments.recovery_mode ? (will.maker.recovery_recipient ?? null) : null;
  const plan = await planSeal({
    guardians: will.guardians.map((g) => ({ id: g.id, recipient: g.recipient })),
    threshold: will.threshold,
    makerRecoveryRecipient,
    bundleId: opts.bundleId,
  });

  const work = await mkdtemp(join(tmpdir(), "heirware-seal-"));
  try {
    const cipher = join(work, "bundle.tar.gz.age");
    const ciphertextSha = await encryptFile(opts.bundle, cipher, plan.recipients);
    const store = openStore(opts.to, { env: opts.env });
    const willBytes = JSON.stringify(will, null, 2);
    const seal = signSeal(
      {
        heirware_seal: "0.2",
        will_id: will.id,
        bundle_id: plan.bundleId,
        created_at: new Date().toISOString(),
        bundle_sha256: await sha256File(opts.bundle),
        bundle_bytes: await fileSize(opts.bundle),
        ciphertext_sha256: ciphertextSha,
        threshold: will.threshold,
        guardians: will.guardians.map((g) => g.id),
        key_commitment: plan.keyCommitment,
        bundle_recipient: plan.bundleRecipient,
        maker_recovery_recipient: makerRecoveryRecipient,
        storage: {
          bundle: layout.bundle(will.id, plan.bundleId),
          shares: Object.fromEntries(will.guardians.map((g) => [g.id, layout.share(will.id, plan.bundleId, g.id)])),
        },
        will_sha256: sha256(willBytes),
        shares_sha256: Object.fromEntries(Object.entries(plan.encryptedShares).map(([gid, b]) => [gid, sha256(b)])),
      },
      signing.secret_key,
    );
    // The signed seal goes last: a bundle without one is incomplete and is never opened.
    await store.putFile(seal.storage.bundle, cipher);
    for (const [gid, bytes] of Object.entries(plan.encryptedShares)) await store.putBytes(layout.share(will.id, plan.bundleId, gid), bytes);
    await store.putBytes(layout.will(will.id, plan.bundleId), willBytes);
    await store.putBytes(layout.seal(will.id, plan.bundleId), JSON.stringify(seal, null, 2));
    ok(`Sealed bundle ${plan.bundleId} into ${opts.to}, signed by the maker`);
    info(`opens with: any ${will.threshold} of ${will.guardians.length} guardians${makerRecoveryRecipient ? ", or the maker's offline recovery key" : ""}`);
    return seal;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** Print what the trust check decided, skipped bundles and any tampering seen. */
function report(sel: Selection, store: EscrowStore) {
  if (sel.keySource === "will") ok(`Checked against the maker's key from the will you gave (${sel.makerKey!.slice(0, 16)}…)`);
  else if (sel.keySource === "bundles") info(`Every signed bundle uses one maker key (${sel.makerKey!.slice(0, 16)}…). Pass --will <published will> to pin it.`);
  for (const s of sel.skipped) warn(`Skipped ${s}`);
  tamperAlerts(store);
}

const printed = new WeakMap<EscrowStore, Set<string>>();
/** Print tampering alerts not printed yet for this store. */
function tamperAlerts(store: EscrowStore): void {
  const done = printed.get(store) ?? new Set<string>();
  printed.set(store, done);
  for (const a of store.alerts()) {
    if (done.has(a)) continue;
    done.add(a);
    warn(`POSSIBLE TAMPERING: ${a}`);
  }
}

async function select(store: EscrowStore, willId: string, opts: ReadOpts & { bundle?: string }) {
  const trustedWill = opts.will ? await loadTrustedWill(opts.will, willId) : undefined;
  return selectBundle(store, willId, { bundle: opts.bundle, trustedWill, allowUnsigned: opts.allowUnsigned });
}

export async function verifyCmd(opts: ReadOpts & { from: string; willId: string; bundle?: string }): Promise<boolean> {
  const store = openStore(opts.from, { env: opts.env });
  const sel = await select(store, opts.willId, opts);
  const { seal } = sel;
  const problems: string[] = [];
  const work = await mkdtemp(join(tmpdir(), "heirware-verify-"));
  try {
    const cipher = join(work, "c");
    await store.getToFile(layout.bundle(opts.willId, seal.bundle_id), cipher);
    if ((await sha256File(cipher)) !== seal.ciphertext_sha256) problems.push("ciphertext hash does not match the seal record");
  } finally {
    await rm(work, { recursive: true, force: true });
  }
  for (const g of seal.guardians) {
    const key = layout.share(opts.willId, seal.bundle_id, g);
    if (!(await store.has(key))) {
      problems.push(`missing share for guardian ${g}`);
      continue;
    }
    const want = seal.shares_sha256?.[g];
    if (want && sha256(await store.getBytes(key)) !== want) problems.push(`share for guardian ${g} does not match the seal record`);
  }
  const willBytes = await store.getBytes(layout.will(opts.willId, seal.bundle_id));
  const will = JSON.parse(new TextDecoder().decode(willBytes)) as Will;
  if (!checkWill(will).valid) problems.push("escrowed will is not valid");
  report(sel, store);
  if (problems.length) {
    problems.forEach(fail);
    return false;
  }
  ok(
    `Bundle ${seal.bundle_id} is intact: ciphertext matches, ${seal.guardians.length} guardian shares present, ` +
      `${seal.signature ? "seal signed by the maker" : "seal UNSIGNED"}, will ${will.signature ? "signed" : "unsigned"}`,
  );
  if (store.alerts().length) {
    fail("The original bundle is intact, but someone added files on top of escrow (see warnings above). Investigate.");
    return false;
  }
  return true;
}

async function finish(outDir: string, store: EscrowStore): Promise<void> {
  const v = await verifyExtracted(outDir);
  if (!v.ok) throw new Error(`Restored files do not match the manifest:\n  ${v.problems.join("\n  ")}`);
  ok(`All ${v.manifest.files.length} files match the manifest (source ${v.manifest.source.commit?.slice(0, 12) ?? "directory copy"})`);
  tamperAlerts(store);
  info(`Restored to ${outDir}. Next: \`heirware restore ${outDir}\``);
}

/** Company died: a quorum of guardians opens the bundle. */
export async function releaseCmd(opts: ReadOpts & { from: string; willId: string; bundle?: string; guardianKey: string[]; out: string }) {
  const store = openStore(opts.from, { env: opts.env });
  const sel = await select(store, opts.willId, opts);
  const { seal } = sel;
  report(sel, store);
  info(`Opening bundle ${seal.bundle_id}`);
  const docs: ShareDocument[] = [];
  for (const path of opts.guardianKey) {
    const key = await loadKey(path, "guardian");
    const shareKey = layout.share(opts.willId, seal.bundle_id, key.id);
    const share = await store.getBytes(shareKey);
    const want = seal.shares_sha256?.[key.id];
    if (want && sha256(share) !== want) throw new Error(`Guardian ${key.id}'s share in escrow does not match the signed seal (tampered)`);
    docs.push(await openShare(share, key.identity));
    ok(`Guardian ${key.id} opened their share`);
  }
  const bundleKey = await combineShares(docs);
  ok(`Bundle key rebuilt from ${docs.length} guardian shares`);
  await openBundle({ store, seal, identity: bundleKey, outDir: resolve(opts.out) });
  await finish(resolve(opts.out), store);
}

/** Company hacked: the maker alone opens the bundle with the offline recovery key. */
export async function recoverCmd(opts: ReadOpts & { from: string; willId: string; bundle?: string; recoveryKey: string; out: string }) {
  const store = openStore(opts.from, { env: opts.env });
  const key = await loadEncryptionKey(opts.recoveryKey);
  if (key.kind !== "maker-recovery") throw new Error(`${opts.recoveryKey} is not a maker-recovery key`);
  const sel = await select(store, opts.willId, opts);
  report(sel, store);
  info(`Restoring bundle ${sel.seal.bundle_id}. After a hack, pick a bundle from BEFORE the breach with --bundle.`);
  await openBundle({ store, seal: sel.seal, identity: key.identity, outDir: resolve(opts.out) });
  ok("Bundle opened with the maker's offline recovery key");
  await finish(resolve(opts.out), store);
}

export async function listCmd(opts: ReadOpts & { from: string; willId: string }) {
  const store = openStore(opts.from, { env: opts.env });
  const ids = await store.listDirs(layout.bundles(opts.willId));
  if (!ids.length) {
    warn("No bundles found");
    return;
  }
  const makerKey = opts.will ? (await loadTrustedWill(opts.will, opts.willId)).maker.signing_key : null;
  for (const id of ids) {
    const b = await inspectBundle(store, opts.willId, id);
    const state =
      b.state === "signed"
        ? makerKey && b.key !== makerKey
          ? `NOT the maker's key (${b.key.slice(0, 16)}…): possible fake`
          : `signed by ${b.key.slice(0, 16)}…${makerKey ? " (the maker)" : ""}`
        : b.state === "unsigned"
          ? "unsigned (test bundle)"
          : `BAD: ${b.reason}`;
    console.log(`${id}  ${state}`);
  }
  tamperAlerts(store);
}

/**
 * Copy escrow to a second provider (e.g. Cloudflare R2 → Backblaze B2).
 * Write-once on both sides: objects already at the target are never
 * overwritten, only compared. Every copied object is read back and hashed.
 */
export async function mirrorCmd(opts: { from: string; to: string; fromEnv?: string; toEnv?: string; willId?: string; dryRun?: boolean }): Promise<boolean> {
  const src = openStore(opts.from, { env: opts.fromEnv });
  const dst = openStore(opts.to, { env: opts.toEnv });
  const prefix = opts.willId ?? "";
  const srcKeys = await src.listKeys(prefix);
  const dstSizes = new Map((await dst.listKeys(prefix)).map((o) => [o.key, o.size]));
  const problems: string[] = [];
  let copied = 0;
  let already = 0;
  const work = await mkdtemp(join(tmpdir(), "heirware-mirror-"));
  try {
    for (const { key, size } of srcKeys) {
      const have = dstSizes.get(key);
      if (have !== undefined) {
        if (have === size) already++;
        else problems.push(`${key}: ${have} bytes at the target but ${size} at the source (left alone; investigate)`);
        continue;
      }
      if (opts.dryRun) {
        info(`would copy ${key} (${size} bytes)`);
        continue;
      }
      const a = join(work, "a");
      const b = join(work, "b");
      await src.getToFile(key, a);
      const want = await sha256File(a);
      await dst.putFile(key, a);
      await dst.getToFile(key, b);
      if ((await sha256File(b)) !== want) problems.push(`${key}: copy at the target does not match the source`);
      else copied++;
      await rm(a, { force: true });
      await rm(b, { force: true });
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }
  const srcAlerts = src.alerts().map((a) => `source: ${a}`);
  const dstAlerts = dst.alerts().map((a) => `target: ${a}`);
  for (const a of [...srcAlerts, ...dstAlerts]) warn(`POSSIBLE TAMPERING: ${a}`);
  problems.forEach(fail);
  const verb = opts.dryRun ? "would copy" : "copied and checked";
  const todo = opts.dryRun ? srcKeys.length - already - problems.length : copied;
  ok(`Mirror ${opts.from} → ${opts.to}: ${verb} ${todo}, already there ${already}, problems ${problems.length}`);
  return problems.length === 0 && srcAlerts.length + dstAlerts.length === 0;
}
