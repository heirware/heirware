/**
 * Which bundle can we trust?
 *
 * Anyone who holds an escrow upload key can ADD files, including a fake bundle
 * with a newer id. A fake bundle can even be encrypted to the real guardians
 * and to the maker's recovery key, because those are public. So we only open
 * bundles whose seal record is signed by the maker's signing key, and we take
 * that key from somewhere the attacker can't write:
 *
 *   1. the will you pass with --will (the maker's published heirware.json), or
 *   2. if you don't, the bundles themselves: if every signed bundle uses the
 *      same key, that's the maker; if they disagree, we stop and ask for --will.
 */
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import {
  checkWill, verifySealSignature, verifySnapshotSignature, type SealRecord, type SnapshotRecord, type Will,
} from "@heirware/core";
import { layout, type EscrowStore } from "../util/store.js";

const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const decode = (b: Uint8Array) => new TextDecoder().decode(b);

/** Load a will from a file or an https:// URL and require a valid maker signature. */
export async function loadTrustedWill(source: string, willId?: string): Promise<Will> {
  let text: string;
  if (/^https?:\/\//.test(source)) {
    const r = await fetch(source);
    if (!r.ok) throw new Error(`Could not fetch the will at ${source} (HTTP ${r.status})`);
    text = await r.text();
  } else {
    text = await readFile(source, "utf8");
  }
  const will = JSON.parse(text) as Will;
  const report = checkWill(will);
  if (!report.valid) throw new Error(`The will in ${source} is not valid:\n  ${report.errors.join("\n  ")}`);
  if (!report.signatureValid) throw new Error(`The will in ${source} is not signed by its maker, so it can't be used to check bundles`);
  if (willId && will.id !== willId) throw new Error(`The will in ${source} is for "${will.id}", not "${willId}"`);
  return will;
}

export type BundleStatus =
  | { id: string; state: "signed"; key: string; seal: SealRecord }
  | { id: string; state: "unsigned"; seal: SealRecord }
  | { id: string; state: "bad"; reason: string };

/** Read and check one bundle's seal record (signature, ids, will hash). */
export async function inspectBundle(store: EscrowStore, willId: string, id: string): Promise<BundleStatus> {
  let seal: SealRecord;
  try {
    seal = JSON.parse(decode(await store.getBytes(layout.seal(willId, id)))) as SealRecord;
  } catch (e) {
    return { id, state: "bad", reason: `seal record missing or unreadable (${(e as Error).message})` };
  }
  if (seal.will_id !== willId || seal.bundle_id !== id) {
    return { id, state: "bad", reason: "seal record belongs to another will or bundle (copied?)" };
  }
  if (!seal.signature) return { id, state: "unsigned", seal };
  if (!verifySealSignature(seal)) return { id, state: "bad", reason: "seal signature does not verify (changed after signing)" };
  if (seal.will_sha256) {
    try {
      const will = await store.getBytes(layout.will(willId, id));
      if (sha256(will) !== seal.will_sha256) return { id, state: "bad", reason: "stored will.json does not match the signed seal" };
      const w = JSON.parse(decode(will)) as Will;
      if (w.maker.signing_key !== seal.signature.key) return { id, state: "bad", reason: "seal is signed by a key that isn't the one in its will" };
    } catch (e) {
      return { id, state: "bad", reason: `stored will.json unreadable (${(e as Error).message})` };
    }
  }
  return { id, state: "signed", key: seal.signature.key, seal };
}

/** Newest first by the signed created_at (ids only have one-second precision); unreadable ones last. */
function newestFirst<T extends { state: string }>(items: T[], time: (t: T) => string | undefined): T[] {
  const at = (t: T) => {
    const v = time(t);
    return v ? Date.parse(v) : Number.NEGATIVE_INFINITY;
  };
  return [...items].sort((a, b) => at(b) - at(a));
}

/**
 * The maker key to trust: the one in the will the caller gave, else the one
 * key every signed item agrees on. Different keys mean someone planted fakes.
 */
export function resolveMakerKey(
  signed: Array<{ id: string; key: string }>,
  trustedWill: Will | undefined,
  what: "bundles" | "snapshots",
): { makerKey: string | null; keySource: "will" | "escrow" | "none" } {
  if (trustedWill) return { makerKey: trustedWill.maker.signing_key, keySource: "will" };
  const keys = [...new Set(signed.map((s) => s.key))];
  if (keys.length > 1) {
    const lines = keys.map((k) => `  ${k.slice(0, 16)}…: ${signed.filter((s) => s.key === k).map((s) => s.id).join(", ")}`);
    throw new Error(
      `POSSIBLE FAKE ${what.toUpperCase()}: ${what} here are signed by ${keys.length} different keys:\n${lines.join("\n")}\n` +
        `Re-run with --will <the maker's published heirware.json> so only the maker's key is trusted.`,
    );
  }
  return keys.length === 1 ? { makerKey: keys[0]!, keySource: "escrow" } : { makerKey: null, keySource: "none" };
}

export interface Selection {
  seal: SealRecord;
  /** The maker key we trusted, and where it came from. */
  makerKey: string | null;
  keySource: "will" | "escrow" | "none";
  /** Human-readable reasons for bundles that were skipped. */
  skipped: string[];
}

/**
 * Pick the bundle to open: the given one, or the newest bundle signed by the
 * maker's key. Throws if the bundles disagree about who the maker is.
 */
export async function selectBundle(
  store: EscrowStore,
  willId: string,
  opts: { bundle?: string; trustedWill?: Will; allowUnsigned?: boolean },
): Promise<Selection> {
  const ids = opts.bundle ? [opts.bundle] : (await store.listDirs(layout.bundles(willId))).reverse(); // newest first
  if (!ids.length) throw new Error(`No bundles in escrow for will "${willId}" at ${store.uri}`);
  const all = newestFirst(await Promise.all(ids.map((id) => inspectBundle(store, willId, id))), (b) => ("seal" in b ? b.seal.created_at : undefined));

  const { makerKey, keySource } = resolveMakerKey(
    all.flatMap((b) => (b.state === "signed" ? [{ id: b.id, key: b.key }] : [])),
    opts.trustedWill,
    "bundles",
  );

  // Look at every bundle (so every suspicious one is reported), then open the newest good one.
  const skipped: string[] = [];
  let chosen: SealRecord | undefined;
  for (const b of all) {
    if (b.state === "signed" && b.key === makerKey) chosen ??= b.seal;
    else if (b.state === "signed") skipped.push(`${b.id}: signed by another key (${b.key.slice(0, 16)}…), NOT the maker: possible fake`);
    else if (b.state === "bad") skipped.push(`${b.id}: ${b.reason}`);
    else if (opts.allowUnsigned && !chosen) {
      skipped.push(`${b.id}: unsigned seal (opened because --allow-unsigned was given)`);
      chosen = b.seal;
    } else skipped.push(`${b.id}: unsigned seal (pass --allow-unsigned to open old test bundles)`);
  }
  if (chosen) return { seal: chosen, makerKey, keySource, skipped };
  throw new Error(
    `No bundle for "${willId}" is signed by the maker's key${makerKey ? ` (${makerKey.slice(0, 16)}…)` : ""}:\n  ${skipped.join("\n  ")}`,
  );
}

export type SnapshotStatus =
  | { id: string; state: "signed"; key: string; record: SnapshotRecord }
  | { id: string; state: "unsigned"; record: SnapshotRecord }
  | { id: string; state: "bad"; reason: string };

/** Read and check one snapshot record (signature and ids). */
export async function inspectSnapshot(store: EscrowStore, willId: string, id: string): Promise<SnapshotStatus> {
  let record: SnapshotRecord;
  try {
    record = JSON.parse(decode(await store.getBytes(layout.snapshotRecord(willId, id)))) as SnapshotRecord;
  } catch (e) {
    return { id, state: "bad", reason: `snapshot record missing or unreadable (${(e as Error).message})` };
  }
  if (record.will_id !== willId || record.snapshot_id !== id) {
    return { id, state: "bad", reason: "snapshot record belongs to another will or snapshot (copied?)" };
  }
  if (!record.signature) return { id, state: "unsigned", record };
  if (!verifySnapshotSignature(record)) return { id, state: "bad", reason: "snapshot signature does not verify (changed after signing)" };
  return { id, state: "signed", key: record.signature.key, record };
}

/**
 * Pick the snapshot to open: the given one, or the newest one signed by the
 * maker (and, with `before`, taken before that moment: e.g. just before a breach).
 */
export async function selectSnapshot(
  store: EscrowStore,
  willId: string,
  opts: { snapshot?: string; before?: Date; trustedWill?: Will },
): Promise<{ record: SnapshotRecord; makerKey: string | null; keySource: Selection["keySource"]; skipped: string[] }> {
  const ids = opts.snapshot ? [opts.snapshot] : (await store.listDirs(layout.snapshots(willId))).reverse();
  if (!ids.length) throw new Error(`No snapshots in escrow for will "${willId}" at ${store.uri}`);
  const all = newestFirst(await Promise.all(ids.map((id) => inspectSnapshot(store, willId, id))), (s) => ("record" in s ? s.record.created_at : undefined));
  const { makerKey, keySource } = resolveMakerKey(
    all.flatMap((s) => (s.state === "signed" ? [{ id: s.id, key: s.key }] : [])),
    opts.trustedWill,
    "snapshots",
  );
  const recoveryKey = opts.trustedWill?.maker.recovery_recipient;
  const skipped: string[] = [];
  let chosen: SnapshotRecord | undefined;
  for (const s of all) {
    if (s.state === "bad") skipped.push(`${s.id}: ${s.reason}`);
    else if (s.state === "unsigned") skipped.push(`${s.id}: unsigned snapshot, never opened`);
    else if (s.key !== makerKey) skipped.push(`${s.id}: signed by another key (${s.key.slice(0, 16)}…), NOT the maker: possible fake`);
    else if (recoveryKey && s.record.recipient !== recoveryKey) skipped.push(`${s.id}: locked to a key that isn't the maker's recovery key`);
    else if (opts.before && !(Date.parse(s.record.created_at) < opts.before.getTime())) continue; // newer than asked: not a fault
    else chosen ??= s.record;
  }
  if (chosen) return { record: chosen, makerKey, keySource, skipped };
  const when = opts.before ? ` taken before ${opts.before.toISOString()}` : "";
  throw new Error(`No snapshot for "${willId}"${when} is signed by the maker's key${skipped.length ? `:\n  ${skipped.join("\n  ")}` : ""}`);
}
