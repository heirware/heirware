import { describe, expect, it } from "vitest";
import {
  combineShares, decryptBytes, encryptBytes, fromUtf8, generateEncryptionKeyPair,
  NotEnoughSharesError, openShare, planSeal,
} from "../src/index.js";
import { makeGuardians } from "./helpers.js";

async function sealed() {
  const guardians = await makeGuardians(5);
  const maker = await generateEncryptionKeyPair();
  const plan = await planSeal({
    guardians: guardians.map((g) => ({ id: g.id, recipient: g.keys.recipient })),
    threshold: 3,
    makerRecoveryRecipient: maker.recipient,
  });
  const ciphertext = await encryptBytes("the whole app", plan.recipients);
  return { guardians, maker, plan, ciphertext };
}

describe("seal: two lifelines", () => {
  it("company dies: any 3 of 5 guardians can open the bundle", async () => {
    const { guardians, plan, ciphertext } = await sealed();
    for (const pick of [[0, 1, 2], [0, 2, 4], [1, 3, 4], [2, 3, 4]]) {
      const docs = await Promise.all(
        pick.map((i) => openShare(plan.encryptedShares[guardians[i]!.id]!, guardians[i]!.keys.identity)),
      );
      const bundleKey = await combineShares(docs);
      expect(fromUtf8(await decryptBytes(ciphertext, [bundleKey]))).toBe("the whole app");
    }
  });

  it("2 guardians are not enough", async () => {
    const { guardians, plan } = await sealed();
    const docs = await Promise.all(
      [0, 1].map((i) => openShare(plan.encryptedShares[guardians[i]!.id]!, guardians[i]!.keys.identity)),
    );
    await expect(combineShares(docs)).rejects.toBeInstanceOf(NotEnoughSharesError);
    // The same guardian twice does not count twice.
    await expect(combineShares([docs[0]!, docs[0]!, docs[1]!])).rejects.toBeInstanceOf(NotEnoughSharesError);
  });

  it("company hacked: the maker's offline recovery key alone opens the bundle", async () => {
    const { maker, ciphertext } = await sealed();
    expect(fromUtf8(await decryptBytes(ciphertext, [maker.identity]))).toBe("the whole app");
  });

  it("nobody else can open it", async () => {
    const { ciphertext } = await sealed();
    const stranger = await generateEncryptionKeyPair();
    await expect(decryptBytes(ciphertext, [stranger.identity])).rejects.toThrow();
  });

  it("a guardian cannot open another guardian's share", async () => {
    const { guardians, plan } = await sealed();
    await expect(openShare(plan.encryptedShares["g1"]!, guardians[1]!.keys.identity)).rejects.toThrow();
  });

  it("a tampered share is detected", async () => {
    const { guardians, plan } = await sealed();
    const docs = await Promise.all(
      [0, 1, 2].map((i) => openShare(plan.encryptedShares[guardians[i]!.id]!, guardians[i]!.keys.identity)),
    );
    const bad = { ...docs[2]!, share: docs[2]!.share.slice(0, -4) + (docs[2]!.share.endsWith("AAAA") ? "BBBB" : "AAAA") };
    await expect(combineShares([docs[0]!, docs[1]!, bad])).rejects.toThrow();
  });

  it("shares from different bundles cannot be mixed", async () => {
    const a = await sealed();
    const b = await sealed();
    const docA = await openShare(a.plan.encryptedShares["g1"]!, a.guardians[0]!.keys.identity);
    const docsB = await Promise.all(
      [1, 2].map((i) => openShare(b.plan.encryptedShares[b.guardians[i]!.id]!, b.guardians[i]!.keys.identity)),
    );
    await expect(combineShares([docA, ...docsB])).rejects.toThrow(/different bundles/);
  });

  it("without recovery mode, the maker cannot open it alone", async () => {
    const guardians = await makeGuardians(3);
    const maker = await generateEncryptionKeyPair();
    const plan = await planSeal({ guardians: guardians.map((g) => ({ id: g.id, recipient: g.keys.recipient })), threshold: 2 });
    const ct = await encryptBytes("x", plan.recipients);
    await expect(decryptBytes(ct, [maker.identity])).rejects.toThrow();
  });
});
