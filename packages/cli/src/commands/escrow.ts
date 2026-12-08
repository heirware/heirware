import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  checkWill, combineShares, openShare, planSeal, verifyWillSignature,
  type SealRecord, type ShareDocument, type Will,
} from "@heirware/core";
import { encryptFile, fileSize, openBundle } from "../lib/bundle-io.js";
import { buildBundle, verifyExtracted, type Manifest } from "../util/bundle.js";
import { readJson, sha256File } from "../util/fsx.js";
import { loadEncryptionKey, loadKey } from "../util/keyfile.js";
import { fail, info, ok, warn } from "../util/log.js";
import { latestBundleId, layout, openStore } from "../util/store.js";

export async function bundleCmd(opts: { will: string; src: string; out: string; image?: string[]; docs?: string }): Promise<Manifest> {
  const will = await readJson<Will>(opts.will);
  const { manifest } = await buildBundle({ willId: will.id, src: resolve(opts.src), outFile: resolve(opts.out), images: opts.image, docs: opts.docs });
  ok(`Bundle written to ${opts.out}`);
  info(`${manifest.files.length} files, source from ${manifest.source.from}${manifest.source.commit ? ` @ ${manifest.source.commit.slice(0, 12)}` : ""}, ${manifest.images.length} image(s)`);
  if (manifest.source.from === "directory") warn("Source was copied from a directory (not a clean git commit): commit first for a reproducible bundle.");
  return manifest;
}

export async function sealCmd(opts: { will: string; bundle: string; to: string }): Promise<SealRecord> {
  const will = await readJson<Will>(opts.will);
  const report = checkWill(will);
  if (!report.valid) throw new Error(`Will is not valid:\n  ${report.errors.join("\n  ")}`);
  if (!report.signed) warn("Will is not signed; sealing anyway (fine for drills, not for production).");

  const makerRecoveryRecipient = will.commitments.recovery_mode ? (will.maker.recovery_recipient ?? null) : null;
  const plan = await planSeal({
    guardians: will.guardians.map((g) => ({ id: g.id, recipient: g.recipient })),
    threshold: will.threshold,
    makerRecoveryRecipient,
  });

  const work = await mkdtemp(join(tmpdir(), "heirware-seal-"));
  try {
    const cipher = join(work, "bundle.tar.gz.age");
    const ciphertextSha = await encryptFile(opts.bundle, cipher, plan.recipients);
    const store = openStore(opts.to);
    const seal: SealRecord = {
      heirware_seal: "0.1",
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
    };
    await store.putFile(seal.storage.bundle, cipher);
    for (const [gid, bytes] of Object.entries(plan.encryptedShares)) await store.putBytes(layout.share(will.id, plan.bundleId, gid), bytes);
    await store.putBytes(layout.will(will.id, plan.bundleId), JSON.stringify(will, null, 2));
    await store.putBytes(layout.seal(will.id, plan.bundleId), JSON.stringify(seal, null, 2));
    ok(`Sealed bundle ${plan.bundleId} into ${opts.to}`);
    info(`opens with: any ${will.threshold} of ${will.guardians.length} guardians${makerRecoveryRecipient ? ", or the maker's offline recovery key" : ""}`);
    return seal;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

export async function verifyCmd(opts: { from: string; willId: string; bundle?: string }): Promise<boolean> {
  const store = openStore(opts.from);
  const bundleId = opts.bundle ?? (await latestBundleId(store, opts.willId));
  const problems: string[] = [];
  const seal = JSON.parse(new TextDecoder().decode(await store.getBytes(layout.seal(opts.willId, bundleId)))) as SealRecord;
  const will = JSON.parse(new TextDecoder().decode(await store.getBytes(layout.will(opts.willId, bundleId)))) as Will;
  if (!checkWill(will).valid) problems.push("escrowed will is not valid");
  if (will.signature && !verifyWillSignature(will)) problems.push("escrowed will signature does not verify");
  const work = await mkdtemp(join(tmpdir(), "heirware-verify-"));
  try {
    const cipher = join(work, "c");
    await store.getToFile(seal.storage.bundle, cipher);
    if ((await sha256File(cipher)) !== seal.ciphertext_sha256) problems.push("ciphertext hash does not match seal record");
  } finally {
    await rm(work, { recursive: true, force: true });
  }
  for (const g of seal.guardians) if (!(await store.has(layout.share(opts.willId, bundleId, g)))) problems.push(`missing share for guardian ${g}`);
  if (problems.length) {
    problems.forEach(fail);
    return false;
  }
  ok(`Bundle ${bundleId} is intact: ciphertext matches, ${seal.guardians.length} guardian shares present, will ${will.signature ? "signed" : "unsigned"}`);
  return true;
}

async function finish(outDir: string): Promise<void> {
  const v = await verifyExtracted(outDir);
  if (!v.ok) throw new Error(`Restored files do not match the manifest:\n  ${v.problems.join("\n  ")}`);
  ok(`All ${v.manifest.files.length} files match the manifest (source ${v.manifest.source.commit?.slice(0, 12) ?? "directory copy"})`);
  info(`Restored to ${outDir}. Next: \`heirware restore ${outDir}\``);
}

/** Company died: a quorum of guardians opens the bundle. */
export async function releaseCmd(opts: { from: string; willId: string; bundle?: string; guardianKey: string[]; out: string }) {
  const store = openStore(opts.from);
  const bundleId = opts.bundle ?? (await latestBundleId(store, opts.willId));
  const docs: ShareDocument[] = [];
  for (const path of opts.guardianKey) {
    const key = await loadKey(path, "guardian");
    const share = await store.getBytes(layout.share(opts.willId, bundleId, key.id));
    docs.push(await openShare(share, key.identity));
    ok(`Guardian ${key.id} opened their share`);
  }
  const bundleKey = await combineShares(docs);
  ok(`Bundle key rebuilt from ${docs.length} guardian shares`);
  await openBundle({ store, willId: opts.willId, bundleId, identity: bundleKey, outDir: resolve(opts.out) });
  await finish(resolve(opts.out));
}

/** Company hacked: the maker alone opens the bundle with the offline recovery key. */
export async function recoverCmd(opts: { from: string; willId: string; bundle?: string; recoveryKey: string; out: string }) {
  const store = openStore(opts.from);
  const bundleId = opts.bundle ?? (await latestBundleId(store, opts.willId));
  const key = await loadEncryptionKey(opts.recoveryKey);
  if (key.kind !== "maker-recovery") throw new Error(`${opts.recoveryKey} is not a maker-recovery key`);
  info(`Restoring bundle ${bundleId}. After a hack, pick a bundle from BEFORE the breach with --bundle.`);
  await openBundle({ store, willId: opts.willId, bundleId, identity: key.identity, outDir: resolve(opts.out) });
  ok("Bundle opened with the maker's offline recovery key");
  await finish(resolve(opts.out));
}

export async function listCmd(opts: { from: string; willId: string }) {
  const store = openStore(opts.from);
  const ids = await store.listDirs(layout.bundles(opts.willId));
  if (!ids.length) {
    warn("No bundles found");
    return;
  }
  for (const id of ids) console.log(id);
}
