/** Encrypt/decrypt bundle files as streams, hashing along the way. */
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import * as tar from "tar";
import { decryptStream, encryptStream } from "@heirware/core";
import { sha256File } from "../util/fsx.js";
import { layout, type EscrowStore } from "../util/store.js";
import type { SealRecord } from "@heirware/core";

async function streamToFileHashed(stream: ReadableStream<Uint8Array>, outPath: string): Promise<string> {
  const hash = createHash("sha256");
  const hashing = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      hash.update(chunk);
      controller.enqueue(chunk);
    },
  });
  await stream.pipeThrough(hashing).pipeTo(Writable.toWeb(createWriteStream(outPath)) as WritableStream<Uint8Array>);
  return hash.digest("hex");
}

export async function encryptFile(inPath: string, outPath: string, recipients: string[]): Promise<string> {
  const input = Readable.toWeb(createReadStream(inPath)) as ReadableStream<Uint8Array>;
  return streamToFileHashed(await encryptStream(input, recipients), outPath);
}

/**
 * Encrypt any stream (a file, or stdin from `mysqldump … |`) into `outPath`,
 * hashing the plaintext and the ciphertext as they pass.
 */
export async function encryptStreamToFile(
  input: ReadableStream<Uint8Array>,
  outPath: string,
  recipients: string[],
): Promise<{ plaintextSha256: string; plaintextBytes: number; ciphertextSha256: string }> {
  const hash = createHash("sha256");
  let bytes = 0;
  const counting = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      hash.update(chunk);
      bytes += chunk.byteLength;
      controller.enqueue(chunk);
    },
  });
  const ciphertextSha256 = await streamToFileHashed(await encryptStream(input.pipeThrough(counting), recipients), outPath);
  return { plaintextSha256: hash.digest("hex"), plaintextBytes: bytes, ciphertextSha256 };
}

export async function decryptFile(inPath: string, outPath: string, identities: string[]): Promise<string> {
  const input = Readable.toWeb(createReadStream(inPath)) as ReadableStream<Uint8Array>;
  return streamToFileHashed(await decryptStream(input, identities), outPath);
}

export async function fileSize(path: string): Promise<number> {
  return (await stat(path)).size;
}

/**
 * Download a sealed bundle, check its hashes against its (already verified)
 * seal record, decrypt it with the given identity, and extract it into `outDir`.
 */
export async function openBundle(opts: {
  store: EscrowStore;
  seal: SealRecord;
  identity: string;
  outDir: string;
}): Promise<SealRecord> {
  const { store, seal } = opts;
  const willId = seal.will_id;
  const bundleId = seal.bundle_id;
  const work = await mkdtemp(join(tmpdir(), "heirware-open-"));
  try {
    const cipher = join(work, "bundle.tar.gz.age");
    await store.getToFile(layout.bundle(willId, bundleId), cipher);
    if ((await sha256File(cipher)) !== seal.ciphertext_sha256) {
      throw new Error("Escrowed ciphertext does not match its seal record (tampered or corrupted)");
    }
    const plain = join(work, "bundle.tar.gz");
    const plainHash = await decryptFile(cipher, plain, [opts.identity]);
    if (plainHash !== seal.bundle_sha256) throw new Error("Decrypted bundle does not match its seal record");
    await mkdir(opts.outDir, { recursive: true });
    await tar.x({ file: plain, cwd: opts.outDir });
    return seal;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
