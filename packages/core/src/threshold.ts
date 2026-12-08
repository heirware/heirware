/**
 * Splitting a bundle key among guardians (Shamir secret sharing, k-of-n).
 *
 * Each guardian receives a *share document* encrypted to that guardian's own
 * public key, so shares can be stored or sent anywhere safely.
 */
import { combine, split } from "shamir-secret-sharing";
import { decryptBytes, encryptBytes } from "./envelope.js";
import { fromBase64Url, fromUtf8, sha256Hex, toBase64Url, utf8 } from "./encoding.js";
import { isIdentity } from "./keys.js";

export interface GuardianRef {
  id: string;
  /** Guardian's public key (`age1pq1…`). */
  recipient: string;
}

export interface ShareDocument {
  heirware_share: "0.1";
  bundle_id: string;
  guardian_id: string;
  threshold: number;
  total: number;
  /** SHA-256 of the bundle identity, to detect wrong or mixed shares. */
  key_commitment: string;
  share: string;
}

/** Commitment to a secret key: lets anyone check a reconstructed key is the right one. */
export function keyCommitment(identity: string): string {
  return sha256Hex(`heirware-key-commitment-v1:${identity.trim()}`);
}

export async function splitIdentity(
  identity: string,
  guardians: GuardianRef[],
  threshold: number,
  bundleId: string,
): Promise<Record<string, Uint8Array>> {
  if (threshold < 2) throw new Error("Threshold must be at least 2");
  if (guardians.length < threshold) throw new Error("Threshold cannot exceed the number of guardians");
  const ids = new Set(guardians.map((g) => g.id));
  if (ids.size !== guardians.length) throw new Error("Guardian ids must be unique");

  const shares = await split(utf8(identity.trim()), guardians.length, threshold);
  const commitment = keyCommitment(identity);
  const out: Record<string, Uint8Array> = {};
  for (const [i, g] of guardians.entries()) {
    const doc: ShareDocument = {
      heirware_share: "0.1",
      bundle_id: bundleId,
      guardian_id: g.id,
      threshold,
      total: guardians.length,
      key_commitment: commitment,
      share: toBase64Url(shares[i]!),
    };
    out[g.id] = await encryptBytes(JSON.stringify(doc), [g.recipient]);
  }
  return out;
}

/** A guardian opens their own encrypted share with their secret key. */
export async function openShare(encryptedShare: Uint8Array, guardianIdentity: string): Promise<ShareDocument> {
  const doc = JSON.parse(fromUtf8(await decryptBytes(encryptedShare, [guardianIdentity]))) as ShareDocument;
  if (doc.heirware_share !== "0.1") throw new Error("Unsupported share document version");
  return doc;
}

export class NotEnoughSharesError extends Error {}

/** Rebuild the bundle identity from at least `threshold` opened shares. */
export async function combineShares(docs: ShareDocument[]): Promise<string> {
  if (docs.length === 0) throw new NotEnoughSharesError("No shares provided");
  const first = docs[0]!;
  for (const d of docs) {
    if (d.bundle_id !== first.bundle_id || d.key_commitment !== first.key_commitment) {
      throw new Error("Shares belong to different bundles");
    }
  }
  const unique = new Map(docs.map((d) => [d.guardian_id, d]));
  if (unique.size < first.threshold) {
    throw new NotEnoughSharesError(`Need ${first.threshold} guardian shares, got ${unique.size}`);
  }
  const secret = fromUtf8(await combine([...unique.values()].map((d) => fromBase64Url(d.share))));
  if (!isIdentity(secret) || keyCommitment(secret) !== first.key_commitment) {
    throw new Error("Shares did not rebuild the bundle key (corrupted or tampered share)");
  }
  return secret;
}
