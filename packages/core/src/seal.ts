/**
 * Sealing: lock a bundle so that EITHER
 *   - any `threshold` guardians together (company died), OR
 *   - the maker alone with the offline recovery key (company was hacked)
 * can open it. Nobody else can.
 */
import { generateEncryptionKeyPair } from "./keys.js";
import { keyCommitment, splitIdentity, type GuardianRef } from "./threshold.js";

export interface SealRecord {
  heirware_seal: "0.1";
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
