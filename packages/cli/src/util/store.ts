/**
 * Escrow storage. Two backends:
 *  - file:///path or a plain path  (local folder; drills and tests)
 *  - s3://bucket/prefix            (Cloudflare R2, Backblaze B2, MinIO, … via the S3 protocol)
 *
 * S3 settings come from an env file (`--env ~/.config/heirware/r2.env`) or the environment:
 *   HEIRWARE_S3_ENDPOINT   e.g. https://<account-id>.eu.r2.cloudflarestorage.com (R2, EU jurisdiction)
 *   HEIRWARE_S3_REGION     default "auto"
 *   AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY
 *
 * Escrow is write-once: `put` refuses to overwrite an existing object.
 *
 * Versioned buckets (Backblaze B2 with Object Lock) keep every version under a
 * lock, but anyone holding a key can still add a newer version or a delete
 * marker on top. On those buckets the store always reads the FIRST version of
 * each object (the original, since escrow is write-once) and records an alert
 * for anything added on top. Unversioned buckets (Cloudflare R2 with a bucket
 * lock) refuse overwrites and deletes outright.
 */
import { createReadStream, createWriteStream, readFileSync } from "node:fs";
import { copyFile, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import {
  GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, ListObjectVersionsCommand, S3Client,
} from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { exists, walk } from "./fsx.js";

export interface StoredObject {
  /** Key relative to the store's root/prefix. */
  key: string;
  size: number;
}

export interface EscrowStore {
  readonly uri: string;
  has(key: string): Promise<boolean>;
  putFile(key: string, localPath: string): Promise<void>;
  putBytes(key: string, bytes: Uint8Array | string): Promise<void>;
  getBytes(key: string): Promise<Uint8Array>;
  getToFile(key: string, localPath: string): Promise<void>;
  /** Immediate child "folder" names under a prefix. */
  listDirs(prefix: string): Promise<string[]>;
  /** Every object under a prefix (originals only, on versioned buckets). */
  listKeys(prefix: string): Promise<StoredObject[]>;
  /** Signs of tampering seen so far (versions or delete markers added on top of originals). */
  alerts(): string[];
}

class AlreadyExistsError extends Error {}

/** Read KEY=VALUE lines (optionally prefixed with `export`); # comments and quotes allowed. */
export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2]!.trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]!] = v;
  }
  return out;
}

class FileStore implements EscrowStore {
  constructor(readonly uri: string, private readonly root: string) {}
  private p(key: string) {
    return join(this.root, ...key.split("/").filter(Boolean));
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
  async listKeys(prefix: string) {
    const dir = this.p(prefix);
    if (!(await exists(dir))) return [];
    const out: StoredObject[] = [];
    for (const rel of await walk(dir)) {
      const key = prefix ? `${prefix.replace(/\/$/, "")}/${rel}` : rel;
      out.push({ key, size: (await stat(this.p(key))).size });
    }
    return out;
  }
  alerts() {
    return [];
  }
}

/** One entry from ListObjectVersions, for one key. */
export interface VersionEntry {
  versionId: string;
  lastModified: Date;
  isDeleteMarker: boolean;
  size?: number;
}

/**
 * Escrow is write-once, so the original of a key is its OLDEST real version.
 * Anything newer (another version, or a delete marker hiding it) was added
 * on top and is reported as possible tampering.
 */
export function pickOriginal(key: string, entries: VersionEntry[]): { original: VersionEntry | null; alerts: string[] } {
  const real = entries.filter((e) => !e.isDeleteMarker).sort((a, b) => a.lastModified.getTime() - b.lastModified.getTime());
  const markers = entries.filter((e) => e.isDeleteMarker);
  const alerts: string[] = [];
  if (real.length > 1) alerts.push(`${key}: ${real.length - 1} newer version(s) were written over the original (ignored; the original was used)`);
  if (markers.length && real.length) alerts.push(`${key}: hidden by ${markers.length} delete marker(s) (ignored; the original was used)`);
  if (markers.length && !real.length) alerts.push(`${key}: only delete markers, no data`);
  return { original: real[0] ?? null, alerts };
}

function httpStatus(e: unknown): number | undefined {
  return (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
}

class S3Store implements EscrowStore {
  private readonly client: S3Client;
  private versioned: Promise<boolean> | null = null;
  private readonly seen = new Set<string>();

  constructor(readonly uri: string, private readonly bucket: string, private readonly prefix: string, env: Record<string, string | undefined>) {
    const endpoint = env.HEIRWARE_S3_ENDPOINT;
    if (!endpoint) throw new Error("Set HEIRWARE_S3_ENDPOINT (e.g. https://<account-id>.eu.r2.cloudflarestorage.com), or pass --env <file>");
    const id = env.AWS_ACCESS_KEY_ID;
    const secret = env.AWS_SECRET_ACCESS_KEY;
    this.client = new S3Client({
      region: env.HEIRWARE_S3_REGION ?? "auto",
      endpoint,
      forcePathStyle: true,
      ...(id && secret ? { credentials: { accessKeyId: id, secretAccessKey: secret } } : {}),
    });
  }
  private k(key: string) {
    return this.prefix ? `${this.prefix}/${key}` : key;
  }
  private rel(full: string) {
    return this.prefix ? full.slice(this.prefix.length + 1) : full;
  }
  private alert(msgs: string[]) {
    for (const m of msgs) this.seen.add(m);
  }
  alerts() {
    return [...this.seen];
  }

  /** Does this bucket keep versions? (B2 yes; R2 answers 501 Not Implemented.) */
  private isVersioned(): Promise<boolean> {
    this.versioned ??= this.client
      .send(new ListObjectVersionsCommand({ Bucket: this.bucket, Prefix: this.k(""), MaxKeys: 1 }))
      .then(() => true)
      .catch((e: unknown) => {
        if (httpStatus(e) === 501 || (e as Error).name === "NotImplemented") return false;
        throw e;
      });
    return this.versioned;
  }

  private async versionsOf(fullKey: string): Promise<VersionEntry[]> {
    const out: VersionEntry[] = [];
    let keyMarker: string | undefined;
    let versionMarker: string | undefined;
    do {
      const r = await this.client.send(
        new ListObjectVersionsCommand({ Bucket: this.bucket, Prefix: fullKey, KeyMarker: keyMarker, VersionIdMarker: versionMarker }),
      );
      for (const v of r.Versions ?? []) {
        if (v.Key === fullKey) out.push({ versionId: v.VersionId!, lastModified: v.LastModified!, isDeleteMarker: false, size: v.Size });
      }
      for (const m of r.DeleteMarkers ?? []) {
        if (m.Key === fullKey) out.push({ versionId: m.VersionId!, lastModified: m.LastModified!, isDeleteMarker: true });
      }
      keyMarker = r.IsTruncated ? r.NextKeyMarker : undefined;
      versionMarker = r.IsTruncated ? r.NextVersionIdMarker : undefined;
    } while (keyMarker);
    return out;
  }

  /** The version id to read: the original on versioned buckets, none on unversioned ones. */
  private async originalVersion(key: string): Promise<string | undefined> {
    if (!(await this.isVersioned())) return undefined;
    const { original, alerts } = pickOriginal(key, await this.versionsOf(this.k(key)));
    this.alert(alerts);
    if (!original) throw new Error(`Not found in escrow: ${key}`);
    return original.versionId;
  }

  async has(key: string) {
    if (await this.isVersioned()) {
      const { original, alerts } = pickOriginal(key, await this.versionsOf(this.k(key)));
      this.alert(alerts);
      return original !== null;
    }
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: this.k(key) }));
      return true;
    } catch (e) {
      if (httpStatus(e) === 404) return false;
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
  private async get(key: string) {
    const VersionId = await this.originalVersion(key);
    return this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: this.k(key), VersionId }));
  }
  async getBytes(key: string) {
    const r = await this.get(key);
    return new Uint8Array(await r.Body!.transformToByteArray());
  }
  async getToFile(key: string, localPath: string) {
    const r = await this.get(key);
    await mkdir(dirname(localPath), { recursive: true });
    await pipeline(r.Body as Readable, createWriteStream(localPath));
  }
  async listDirs(prefix: string) {
    const out = new Set<string>();
    const full = this.k(prefix.replace(/\/$/, "")) + "/";
    const add = (prefixes: Array<{ Prefix?: string }> | undefined) => {
      for (const cp of prefixes ?? []) {
        const name = cp.Prefix?.slice(full.length).replace(/\/$/, "");
        if (name) out.add(name);
      }
    };
    if (await this.isVersioned()) {
      // List versions, so folders hidden behind delete markers still show up.
      let keyMarker: string | undefined;
      let versionMarker: string | undefined;
      do {
        const r = await this.client.send(new ListObjectVersionsCommand({
          Bucket: this.bucket, Prefix: full, Delimiter: "/", KeyMarker: keyMarker, VersionIdMarker: versionMarker,
        }));
        add(r.CommonPrefixes);
        keyMarker = r.IsTruncated ? r.NextKeyMarker : undefined;
        versionMarker = r.IsTruncated ? r.NextVersionIdMarker : undefined;
      } while (keyMarker);
    } else {
      let token: string | undefined;
      do {
        const r = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: full, Delimiter: "/", ContinuationToken: token }));
        add(r.CommonPrefixes);
        token = r.NextContinuationToken;
      } while (token);
    }
    return [...out].sort();
  }
  async listKeys(prefix: string) {
    const full = prefix ? this.k(prefix.replace(/\/$/, "")) + "/" : this.k("");
    if (await this.isVersioned()) {
      const byKey = new Map<string, VersionEntry[]>();
      let keyMarker: string | undefined;
      let versionMarker: string | undefined;
      do {
        const r = await this.client.send(
          new ListObjectVersionsCommand({ Bucket: this.bucket, Prefix: full, KeyMarker: keyMarker, VersionIdMarker: versionMarker }),
        );
        for (const v of r.Versions ?? []) {
          const list = byKey.get(v.Key!) ?? [];
          list.push({ versionId: v.VersionId!, lastModified: v.LastModified!, isDeleteMarker: false, size: v.Size });
          byKey.set(v.Key!, list);
        }
        for (const m of r.DeleteMarkers ?? []) {
          const list = byKey.get(m.Key!) ?? [];
          list.push({ versionId: m.VersionId!, lastModified: m.LastModified!, isDeleteMarker: true });
          byKey.set(m.Key!, list);
        }
        keyMarker = r.IsTruncated ? r.NextKeyMarker : undefined;
        versionMarker = r.IsTruncated ? r.NextVersionIdMarker : undefined;
      } while (keyMarker);
      const out: StoredObject[] = [];
      for (const [fullKey, entries] of byKey) {
        const key = this.rel(fullKey);
        const { original, alerts } = pickOriginal(key, entries);
        this.alert(alerts);
        if (original) out.push({ key, size: original.size ?? 0 });
      }
      return out.sort((a, b) => a.key.localeCompare(b.key));
    }
    const out: StoredObject[] = [];
    let token: string | undefined;
    do {
      const r = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: full, ContinuationToken: token }));
      for (const o of r.Contents ?? []) out.push({ key: this.rel(o.Key!), size: o.Size ?? 0 });
      token = r.NextContinuationToken;
    } while (token);
    return out.sort((a, b) => a.key.localeCompare(b.key));
  }
}

/**
 * Open an escrow store. `env` is an optional env file with the S3 settings
 * for this store (so two stores, e.g. R2 and B2, can be used in one command).
 */
export function openStore(uri: string, opts: { env?: string } = {}): EscrowStore {
  if (uri.startsWith("s3://")) {
    const [bucket, ...rest] = uri.slice("s3://".length).split("/");
    if (!bucket) throw new Error(`Bad S3 URI: ${uri}`);
    const env = opts.env ? parseEnvFile(readFileSync(resolve(opts.env), "utf8")) : process.env;
    return new S3Store(uri, bucket, rest.filter(Boolean).join("/"), env);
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
  snapshots: (willId: string) => `${willId}/snapshots`,
  snapshot: (willId: string, id: string) => `${willId}/snapshots/${id}/snapshot.age`,
  snapshotRecord: (willId: string, id: string) => `${willId}/snapshots/${id}/snapshot.json`,
};

export { Readable };
