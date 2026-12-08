/**
 * Encryption envelopes (age format). One file can be locked to several
 * recipients at once, e.g. the guardians' bundle key *and* the maker's
 * offline recovery key.
 */
import { Decrypter, Encrypter } from "age-encryption";

function encrypter(recipients: string[]): Encrypter {
  if (recipients.length === 0) throw new Error("At least one recipient is required");
  const e = new Encrypter();
  for (const r of recipients) e.addRecipient(r.trim());
  return e;
}

function decrypter(identities: string[]): Decrypter {
  if (identities.length === 0) throw new Error("At least one identity is required");
  const d = new Decrypter();
  for (const i of identities) d.addIdentity(i.trim());
  return d;
}

export async function encryptBytes(plaintext: Uint8Array | string, recipients: string[]): Promise<Uint8Array> {
  return encrypter(recipients).encrypt(plaintext);
}

export async function decryptBytes(ciphertext: Uint8Array, identities: string[]): Promise<Uint8Array> {
  return decrypter(identities).decrypt(ciphertext);
}

/** Streaming encryption for large bundles (Docker images can be gigabytes). */
export async function encryptStream(
  plaintext: ReadableStream<Uint8Array>,
  recipients: string[],
): Promise<ReadableStream<Uint8Array>> {
  return encrypter(recipients).encrypt(plaintext);
}

export async function decryptStream(
  ciphertext: ReadableStream<Uint8Array>,
  identities: string[],
): Promise<ReadableStream<Uint8Array>> {
  return decrypter(identities).decrypt(ciphertext);
}
