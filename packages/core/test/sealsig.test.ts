import { describe, expect, it } from "vitest";
import {
  generateSigningKeyPair, signSeal, signSnapshot, signWill, verifySealSignature, verifySnapshotSignature,
  type SealRecord, type SnapshotRecord,
} from "../src/index.js";
import { makeWill } from "./helpers.js";

const base = (): SealRecord => ({
  heirware_seal: "0.2",
  will_id: "example-app",
  bundle_id: "20261209T120000Z-00000000",
  created_at: "2026-12-09T12:00:00Z",
  bundle_sha256: "a".repeat(64),
  bundle_bytes: 123,
  ciphertext_sha256: "b".repeat(64),
  threshold: 3,
  guardians: ["g1", "g2", "g3", "g4", "g5"],
  key_commitment: "c".repeat(64),
  bundle_recipient: "age1pq1example",
  maker_recovery_recipient: null,
  storage: { bundle: "x", shares: {} },
  will_sha256: "d".repeat(64),
  shares_sha256: { g1: "e".repeat(64) },
});

describe("seal signatures", () => {
  it("sign → verify, and only against the right maker key", () => {
    const maker = generateSigningKeyPair();
    const other = generateSigningKeyPair();
    const seal = signSeal(base(), maker.secretKey);
    expect(seal.heirware_seal).toBe("0.2");
    expect(seal.signature?.key).toBe(maker.publicKey);
    expect(verifySealSignature(seal)).toBe(true);
    expect(verifySealSignature(seal, maker.publicKey)).toBe(true);
    expect(verifySealSignature(seal, other.publicKey)).toBe(false);
  });

  it("any change to the record breaks the signature", () => {
    const maker = generateSigningKeyPair();
    const seal = signSeal(base(), maker.secretKey);
    for (const tampered of [
      { ...seal, bundle_id: "20991231T000000Z-ffffffff" },
      { ...seal, ciphertext_sha256: "f".repeat(64) },
      { ...seal, bundle_recipient: "age1pq1attacker" },
      { ...seal, shares_sha256: { g1: "0".repeat(64) } },
      { ...seal, will_sha256: undefined },
    ]) {
      expect(verifySealSignature(tampered)).toBe(false);
    }
  });

  it("an unsigned seal never verifies, and swapping in another key's signature fails", () => {
    const maker = generateSigningKeyPair();
    const attacker = generateSigningKeyPair();
    expect(verifySealSignature(base())).toBe(false);
    const real = signSeal(base(), maker.secretKey);
    const forged = { ...real, signature: { ...real.signature!, key: attacker.publicKey } };
    expect(verifySealSignature(forged)).toBe(false);
  });

  it("a will signature can't be reused as a seal signature (domain separation)", async () => {
    const { will, signingSecret } = await makeWill();
    const signedWill = signWill(will, signingSecret);
    const seal = { ...base(), signature: signedWill.signature! } as SealRecord;
    expect(verifySealSignature(seal)).toBe(false);
  });
});

describe("snapshot signatures", () => {
  const record = (): SnapshotRecord => ({
    heirware_snapshot: "0.1",
    will_id: "example-app",
    snapshot_id: "20261212T090000Z-00000000",
    created_at: "2026-12-12T09:00:00Z",
    plaintext_sha256: "a".repeat(64),
    plaintext_bytes: 10,
    ciphertext_sha256: "b".repeat(64),
    recipient: "age1pq1maker",
    storage: { snapshot: "x" },
  });

  it("sign → verify; any change, or another key, fails", () => {
    const maker = generateSigningKeyPair();
    const other = generateSigningKeyPair();
    const r = signSnapshot(record(), maker.secretKey);
    expect(verifySnapshotSignature(r, maker.publicKey)).toBe(true);
    expect(verifySnapshotSignature(r, other.publicKey)).toBe(false);
    expect(verifySnapshotSignature({ ...r, created_at: "2026-12-01T00:00:00Z" })).toBe(false);
    expect(verifySnapshotSignature({ ...r, recipient: "age1pq1attacker" })).toBe(false);
    expect(verifySnapshotSignature(record())).toBe(false);
  });

  it("a seal signature can't pass as a snapshot signature", () => {
    const maker = generateSigningKeyPair();
    const seal = signSeal(base(), maker.secretKey);
    expect(verifySnapshotSignature({ ...record(), signature: seal.signature! })).toBe(false);
  });
});
