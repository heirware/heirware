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
import { checkWill, verifySealSignature, type SealRecord, type Will } from "@heirware/core";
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

export interface Selection {
  seal: SealRecord;
  /** The maker key we trusted, and where it came from. */
  makerKey: string | null;
  keySource: "will" | "bundles" | "none";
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
  const all = await Promise.all(ids.map((id) => inspectBundle(store, willId, id)));

  let makerKey: string | null = null;
  let keySource: Selection["keySource"] = "none";
  if (opts.trustedWill) {
    makerKey = opts.trustedWill.maker.signing_key;
    keySource = "will";
  } else {
    const keys = [...new Set(all.filter((b) => b.state === "signed").map((b) => (b as { key: string }).key))];
    if (keys.length > 1) {
      const lines = keys.map((k) => `  ${k.slice(0, 16)}…: ${all.filter((b) => b.state === "signed" && b.key === k).map((b) => b.id).join(", ")}`);
      throw new Error(
        `POSSIBLE FAKE BUNDLES: bundles here are signed by ${keys.length} different keys:\n${lines.join("\n")}\n` +
          `Re-run with --will <the maker's published heirware.json> so only the maker's key is trusted.`,
      );
    }
    if (keys.length === 1) {
      makerKey = keys[0]!;
      keySource = "bundles";
    }
  }

  const skipped: string[] = [];
  for (const b of all) {
    if (b.state === "signed" && b.key === makerKey) return { seal: b.seal, makerKey, keySource, skipped };
    if (b.state === "signed") skipped.push(`${b.id}: signed by another key (${b.key.slice(0, 16)}…), NOT the maker: possible fake`);
    else if (b.state === "bad") skipped.push(`${b.id}: ${b.reason}`);
    else if (opts.allowUnsigned) {
      skipped.push(`${b.id}: unsigned seal (opened because --allow-unsigned was given)`);
      return { seal: b.seal, makerKey, keySource, skipped };
    } else skipped.push(`${b.id}: unsigned seal (pass --allow-unsigned to open old test bundles)`);
  }
  throw new Error(
    `No bundle for "${willId}" is signed by the maker's key${makerKey ? ` (${makerKey.slice(0, 16)}…)` : ""}:\n  ${skipped.join("\n  ")}`,
  );
}
