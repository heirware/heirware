/**
 * Maker snapshots (recovery mode): full database dumps encrypted ONLY to the
 * maker's offline recovery key. Guardians can't open them and they're never
 * released: they exist so a hacked maker can restore data from a point before
 * the breach. Users' own packages are separate and only users can open those.
 */
import { utf8 } from "./encoding.js";
import { signBytes, signingPublicOf, verifyBytes } from "./keys.js";
import type { SealSignature } from "./seal.js";
import { canonicalJson } from "./will.js";

export interface SnapshotRecord {
  heirware_snapshot: "0.1";
  will_id: string;
  snapshot_id: string;
  created_at: string;
  /** Free text, e.g. "nightly" or "before migration 042". */
  label?: string;
  plaintext_sha256: string;
  plaintext_bytes: number;
  ciphertext_sha256: string;
  /** The maker's offline recovery public key: the only recipient. */
  recipient: string;
  storage: { snapshot: string };
  signature?: SealSignature;
}

function payload(record: SnapshotRecord): Uint8Array {
  const { signature: _ignored, ...unsigned } = record;
  return utf8(`heirware-snapshot-v1:${canonicalJson(unsigned)}`);
}

export function signSnapshot(record: SnapshotRecord, secretKey: string): SnapshotRecord {
  const { signature: _old, ...unsigned } = record;
  return { ...unsigned, signature: { alg: "ed25519", key: signingPublicOf(secretKey), value: signBytes(payload(unsigned), secretKey) } };
}

/** True when the record carries a valid signature (from `makerKey`, if given). */
export function verifySnapshotSignature(record: SnapshotRecord, makerKey?: string): boolean {
  const sig = record.signature;
  if (!sig || sig.alg !== "ed25519") return false;
  if (makerKey && sig.key !== makerKey) return false;
  try {
    return verifyBytes(payload(record), sig.value, sig.key);
  } catch {
    return false;
  }
}
