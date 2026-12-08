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

export async function decryptFile(inPath: string, outPath: string, identities: string[]): Promise<string> {
  const input = Readable.toWeb(createReadStream(inPath)) as ReadableStream<Uint8Array>;
  return streamToFileHashed(await decryptStream(input, identities), outPath);
}

export async function fileSize(path: string): Promise<number> {
  return (await stat(path)).size;
}

/**
 * Download a sealed bundle, check its hashes against seal.json, decrypt it
 * with the given identity, and extract it into `outDir`.
 */
export async function openBundle(opts: {
  store: EscrowStore;
  willId: string;
  bundleId: string;
  identity: string;
  outDir: string;
}): Promise<SealRecord> {
  const { store, willId, bundleId } = opts;
  const seal = JSON.parse(new TextDecoder().decode(await store.getBytes(layout.seal(willId, bundleId)))) as SealRecord;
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
