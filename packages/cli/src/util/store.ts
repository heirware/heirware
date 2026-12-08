/**
 * Escrow storage. Two backends:
 *  - file:///path or a plain path  (local folder; drills and tests)
 *  - s3://bucket/prefix            (Cloudflare R2, Backblaze B2, MinIO, … via the S3 protocol)
 *
 * S3 settings come from the environment:
 *   HEIRWARE_S3_ENDPOINT   e.g. https://<account-id>.r2.cloudflarestorage.com  (R2, jurisdiction EU: https://<account-id>.eu.r2.cloudflarestorage.com)
 *   HEIRWARE_S3_REGION     default "auto"
 *   AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY  (use a write-only token for sealing)
 *
 * Escrow is write-once: `put` refuses to overwrite an existing object.
 */
import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { exists } from "./fsx.js";

export interface EscrowStore {
  readonly uri: string;
  has(key: string): Promise<boolean>;
  putFile(key: string, localPath: string): Promise<void>;
  putBytes(key: string, bytes: Uint8Array | string): Promise<void>;
  getBytes(key: string): Promise<Uint8Array>;
  getToFile(key: string, localPath: string): Promise<void>;
  /** Immediate child "folder" names under a prefix. */
  listDirs(prefix: string): Promise<string[]>;
}

class AlreadyExistsError extends Error {}

class FileStore implements EscrowStore {
  constructor(readonly uri: string, private readonly root: string) {}
  private p(key: string) {
    return join(this.root, ...key.split("/"));
  }
  has(key: string) {
    return exists(this.p(key));
  }
  private async guard(key: string) {
    if (await this.has(key)) throw new AlreadyExistsError(`Escrow is write-once: ${key} already exists`);
    await mkdir(dirname(this.p(key)), { recursive: true });
  }
  async putFile(key: string, localPath: string) {
    await this.guard(key);
    await copyFile(localPath, this.p(key));
  }
  async putBytes(key: string, bytes: Uint8Array | string) {
    await this.guard(key);
    await writeFile(this.p(key), bytes);
  }
  async getBytes(key: string) {
    return new Uint8Array(await readFile(this.p(key)));
  }
  async getToFile(key: string, localPath: string) {
    await mkdir(dirname(localPath), { recursive: true });
    await copyFile(this.p(key), localPath);
  }
  async listDirs(prefix: string) {
    const dir = this.p(prefix);
    if (!(await exists(dir))) return [];
    return (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
  }
}

class S3Store implements EscrowStore {
  private readonly client: S3Client;
  constructor(readonly uri: string, private readonly bucket: string, private readonly prefix: string) {
    const endpoint = process.env.HEIRWARE_S3_ENDPOINT;
    if (!endpoint) throw new Error("Set HEIRWARE_S3_ENDPOINT (e.g. https://<account-id>.r2.cloudflarestorage.com)");
    this.client = new S3Client({
      region: process.env.HEIRWARE_S3_REGION ?? "auto",
      endpoint,
      forcePathStyle: true,
    });
  }
  private k(key: string) {
    return this.prefix ? `${this.prefix}/${key}` : key;
  }
  async has(key: string) {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: this.k(key) }));
      return true;
    } catch (e) {
      const status = (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
      if (status === 404) return false;
      throw e;
    }
  }
  private async guard(key: string) {
    if (await this.has(key)) throw new AlreadyExistsError(`Escrow is write-once: ${key} already exists`);
  }
  async putFile(key: string, localPath: string) {
    await this.guard(key);
    await new Upload({ client: this.client, params: { Bucket: this.bucket, Key: this.k(key), Body: createReadStream(localPath) } }).done();
  }
  async putBytes(key: string, bytes: Uint8Array | string) {
    await this.guard(key);
    await new Upload({ client: this.client, params: { Bucket: this.bucket, Key: this.k(key), Body: bytes } }).done();
  }
  async getBytes(key: string) {
    const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: this.k(key) }));
    return new Uint8Array(await r.Body!.transformToByteArray());
  }
  async getToFile(key: string, localPath: string) {
    const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: this.k(key) }));
    await mkdir(dirname(localPath), { recursive: true });
    await pipeline(r.Body as Readable, createWriteStream(localPath));
  }
  async listDirs(prefix: string) {
    const out = new Set<string>();
    let token: string | undefined;
    const full = `${this.k(prefix)}/`;
    do {
      const r = await this.client.send(
        new ListObjectsV2Command({ Bucket: this.bucket, Prefix: full, Delimiter: "/", ContinuationToken: token }),
      );
      for (const cp of r.CommonPrefixes ?? []) {
        const name = cp.Prefix?.slice(full.length).replace(/\/$/, "");
        if (name) out.add(name);
      }
      token = r.NextContinuationToken;
    } while (token);
    return [...out].sort();
  }
}

export function openStore(uri: string): EscrowStore {
  if (uri.startsWith("s3://")) {
    const [bucket, ...rest] = uri.slice("s3://".length).split("/");
    if (!bucket) throw new Error(`Bad S3 URI: ${uri}`);
    return new S3Store(uri, bucket, rest.filter(Boolean).join("/"));
  }
  const path = uri.startsWith("file://") ? fileURLToPath(uri) : resolve(uri);
  return new FileStore(uri, path);
}

/** Escrow layout (spec/bundle-format.md). */
export const layout = {
  bundles: (willId: string) => `${willId}/bundles`,
  bundle: (willId: string, bundleId: string) => `${willId}/bundles/${bundleId}/bundle.tar.gz.age`,
  seal: (willId: string, bundleId: string) => `${willId}/bundles/${bundleId}/seal.json`,
  share: (willId: string, bundleId: string, guardianId: string) => `${willId}/bundles/${bundleId}/shares/${guardianId}.age`,
  will: (willId: string, bundleId: string) => `${willId}/bundles/${bundleId}/will.json`,
  userDir: (willId: string, handle: string) => `${willId}/users/${handle}`,
  user: (willId: string, handle: string, stamp: string) => `${willId}/users/${handle}/${stamp}/package.age`,
};

export async function latestBundleId(store: EscrowStore, willId: string): Promise<string> {
  const ids = await store.listDirs(layout.bundles(willId));
  const last = ids.at(-1);
  if (!last) throw new Error(`No bundles in escrow for will "${willId}" at ${store.uri}`);
  return last;
}

export { Readable };
