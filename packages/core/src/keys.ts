/**
 * Key material used by Heirware.
 *
 * - Encryption keys are age identities. Heirware uses the post-quantum hybrid
 *   type (ML-KEM-768 + X25519, `AGE-SECRET-KEY-PQ-1…` / `age1pq1…`) because
 *   escrowed bundles and data may sit in storage for years
 *   ("harvest now, decrypt later").
 * - Signing keys are Ed25519, used for wills and heartbeats.
 */
import { generateHybridIdentity, identityToRecipient } from "age-encryption";
import { ed25519 } from "@noble/curves/ed25519.js";
import { bech32 } from "@scure/base";
import { entropyToMnemonic, mnemonicToEntropy, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { fromBase64Url, toBase64Url } from "./encoding.js";

export interface EncryptionKeyPair {
  /** Secret. `AGE-SECRET-KEY-PQ-1…`. Never upload this. */
  identity: string;
  /** Public. `age1pq1…`. Safe to publish in a will. */
  recipient: string;
}

export interface SigningKeyPair {
  /** Secret. `ed25519-secret:<base64url>` */
  secretKey: string;
  /** Public. `ed25519:<base64url>` */
  publicKey: string;
}

const PQ_IDENTITY_PREFIX = "AGE-SECRET-KEY-PQ-";
const BECH32_LIMIT = false as const;

export async function generateEncryptionKeyPair(): Promise<EncryptionKeyPair> {
  const identity = await generateHybridIdentity();
  return { identity, recipient: await identityToRecipient(identity) };
}

export async function recipientOf(identity: string): Promise<string> {
  return identityToRecipient(identity.trim());
}

export function isIdentity(s: string): boolean {
  return /^AGE-SECRET-KEY-(PQ-)?1[0-9A-Z]+$/.test(s.trim());
}

export function isRecipient(s: string): boolean {
  return /^age1[0-9a-z]+$/.test(s.trim());
}

/**
 * Encode a post-quantum identity (a 32-byte seed) as 24 BIP-39 words, so a
 * person can write it on paper. Only PQ identities are supported.
 */
export function identityToWords(identity: string): string {
  const id = identity.trim();
  if (!id.startsWith(PQ_IDENTITY_PREFIX)) {
    throw new Error("Only post-quantum identities (AGE-SECRET-KEY-PQ-1…) can be written as words");
  }
  const { words } = bech32.decode(id.toLowerCase() as `${string}1${string}`, BECH32_LIMIT);
  const seed = bech32.fromWords(words);
  if (seed.length !== 32) throw new Error(`Unexpected identity seed length ${seed.length}`);
  return entropyToMnemonic(seed, wordlist);
}

/** Inverse of {@link identityToWords}. Accepts extra spaces and any case. */
export function wordsToIdentity(words: string): string {
  const phrase = words.trim().toLowerCase().split(/\s+/).join(" ");
  if (!validateMnemonic(phrase, wordlist)) {
    throw new Error("These recovery words are not valid (check spelling and order)");
  }
  const seed = mnemonicToEntropy(phrase, wordlist);
  return bech32.encode(PQ_IDENTITY_PREFIX.toLowerCase(), bech32.toWords(seed), BECH32_LIMIT).toUpperCase();
}

export function generateSigningKeyPair(): SigningKeyPair {
  const { secretKey, publicKey } = ed25519.keygen();
  return {
    secretKey: `ed25519-secret:${toBase64Url(secretKey)}`,
    publicKey: `ed25519:${toBase64Url(publicKey)}`,
  };
}

export function parseSigningSecret(s: string): Uint8Array {
  const m = /^ed25519-secret:([A-Za-z0-9_-]+)$/.exec(s.trim());
  if (!m?.[1]) throw new Error("Not an Ed25519 secret key (expected ed25519-secret:…)");
  return fromBase64Url(m[1]);
}

export function parseSigningPublic(s: string): Uint8Array {
  const m = /^ed25519:([A-Za-z0-9_-]+)$/.exec(s.trim());
  if (!m?.[1]) throw new Error("Not an Ed25519 public key (expected ed25519:…)");
  return fromBase64Url(m[1]);
}

export function signingPublicOf(secretKey: string): string {
  return `ed25519:${toBase64Url(ed25519.getPublicKey(parseSigningSecret(secretKey)))}`;
}

export function signBytes(message: Uint8Array, secretKey: string): string {
  return toBase64Url(ed25519.sign(message, parseSigningSecret(secretKey)));
}

export function verifyBytes(message: Uint8Array, signature: string, publicKey: string): boolean {
  try {
    return ed25519.verify(fromBase64Url(signature), message, parseSigningPublic(publicKey));
  } catch {
    return false;
  }
}
