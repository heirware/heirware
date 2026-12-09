/**
 * Sealing: lock a bundle so that EITHER
 *   - any `threshold` guardians together (company died), OR
 *   - the maker alone with the offline recovery key (company was hacked)
 * can open it. Nobody else can.
 */
import { utf8 } from "./encoding.js";
import { generateEncryptionKeyPair, signBytes, signingPublicOf, verifyBytes } from "./keys.js";
import { keyCommitment, splitIdentity, type GuardianRef } from "./threshold.js";
import { canonicalJson } from "./will.js";

export interface SealSignature {
  alg: "ed25519";
  /** The maker's signing key (same as `maker.signing_key` in the will). */
  key: string;
  value: string;
}

export interface SealRecord {
  /** "0.2" seals are signed by the maker; "0.1" seals (Phase 0 tests) are not. */
  heirware_seal: "0.1" | "0.2";
  will_id: string;
  bundle_id: string;
  created_at: string;
  /** SHA-256 of the plaintext bundle (tar). Checked after every release/recovery. */
  bundle_sha256: string;
  bundle_bytes: number;
  /** SHA-256 of the encrypted file stored in escrow. */
  ciphertext_sha256: string;
  threshold: number;
  guardians: string[];
  key_commitment: string;
  /** Public half of the bundle key. */
  bundle_recipient: string;
  /** Maker's offline recovery public key, if recovery mode is on. */
  maker_recovery_recipient: string | null;
  storage: { bundle: string; shares: Record<string, string> };
  /** 0.2: SHA-256 of the will.json stored next to the bundle. */
  will_sha256?: string;
  /** 0.2: SHA-256 of each stored guardian share file. */
  shares_sha256?: Record<string, string>;
  /** 0.2: maker's Ed25519 signature over the rest of the record. */
  signature?: SealSignature;
}

/** Domain-separated, so a seal signature can never pass as a will signature. */
function sealPayload(seal: SealRecord): Uint8Array {
  const { signature: _ignored, ...unsigned } = seal;
  return utf8(`heirware-seal-v1:${canonicalJson(unsigned)}`);
}

/** Sign a seal record with the maker's signing key. */
export function signSeal(seal: SealRecord, secretKey: string): SealRecord {
  const { signature: _old, ...unsigned } = seal;
  const record: SealRecord = { ...unsigned, heirware_seal: "0.2" };
  return { ...record, signature: { alg: "ed25519", key: signingPublicOf(secretKey), value: signBytes(sealPayload(record), secretKey) } };
}

/**
 * True when the seal carries a valid signature. With `makerKey`, the
 * signature must also come from that key (the key in the maker's will).
 */
export function verifySealSignature(seal: SealRecord, makerKey?: string): boolean {
  const sig = seal.signature;
  if (!sig || sig.alg !== "ed25519") return false;
  if (makerKey && sig.key !== makerKey) return false;
  try {
    return verifyBytes(sealPayload(seal), sig.value, sig.key);
  } catch {
    return false;
  }
}

export interface SealPlan {
  bundleId: string;
  /** Recipients to encrypt the bundle to. */
  recipients: string[];
  bundleRecipient: string;
  keyCommitment: string;
  /** Guardian id → encrypted share document. */
  encryptedShares: Record<string, Uint8Array>;
}

export function newBundleId(now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const rand = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, "0")).join("");
  return `${stamp}-${rand}`;
}

/**
 * Create a fresh one-time bundle key, split it among guardians, and return
 * the recipient list. The bundle *secret* key is discarded after splitting:
 * only the guardians (together) can rebuild it.
 */
export async function planSeal(opts: {
  guardians: GuardianRef[];
  threshold: number;
  makerRecoveryRecipient?: string | null;
  bundleId?: string;
}): Promise<SealPlan> {
  const bundleId = opts.bundleId ?? newBundleId();
  const bundleKey = await generateEncryptionKeyPair();
  const encryptedShares = await splitIdentity(bundleKey.identity, opts.guardians, opts.threshold, bundleId);
  const recipients = [bundleKey.recipient];
  if (opts.makerRecoveryRecipient) recipients.push(opts.makerRecoveryRecipient);
  return {
    bundleId,
    recipients,
    bundleRecipient: bundleKey.recipient,
    keyCommitment: keyCommitment(bundleKey.identity),
    encryptedShares,
  };
}
