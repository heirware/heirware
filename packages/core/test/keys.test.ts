import { describe, expect, it } from "vitest";
import {
  generateEncryptionKeyPair, generateSigningKeyPair, identityToWords, recipientOf,
  signBytes, signingPublicOf, utf8, verifyBytes, wordsToIdentity,
} from "../src/index.js";

describe("encryption keys", () => {
  it("are post-quantum hybrid age keys", async () => {
    const k = await generateEncryptionKeyPair();
    expect(k.identity.startsWith("AGE-SECRET-KEY-PQ-1")).toBe(true);
    expect(k.recipient.startsWith("age1pq1")).toBe(true);
    expect(await recipientOf(k.identity)).toBe(k.recipient);
  });

  it("round-trip through 24 recovery words", async () => {
    const k = await generateEncryptionKeyPair();
    const words = identityToWords(k.identity);
    expect(words.split(" ")).toHaveLength(24);
    expect(wordsToIdentity(words)).toBe(k.identity);
    expect(wordsToIdentity(`  ${words.toUpperCase().replace(/ /g, "   ")} `)).toBe(k.identity);
  });

  it("reject wrong recovery words", async () => {
    const k = await generateEncryptionKeyPair();
    const words = identityToWords(k.identity).split(" ");
    [words[0], words[1]] = [words[1]!, words[0]!];
    expect(() => wordsToIdentity(words.join(" "))).toThrow(/not valid/);
  });
});

describe("signing keys", () => {
  it("sign and verify", () => {
    const k = generateSigningKeyPair();
    expect(signingPublicOf(k.secretKey)).toBe(k.publicKey);
    const sig = signBytes(utf8("still alive"), k.secretKey);
    expect(verifyBytes(utf8("still alive"), sig, k.publicKey)).toBe(true);
    expect(verifyBytes(utf8("still alive!"), sig, k.publicKey)).toBe(false);
    expect(verifyBytes(utf8("still alive"), sig, generateSigningKeyPair().publicKey)).toBe(false);
  });
});
