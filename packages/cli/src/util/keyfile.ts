/**
 * Key files are small JSON files with mode 0600. They hold SECRET keys.
 * Keep them out of git, off servers, and (for the maker recovery key) offline.
 */
import { readJson, writeSecret } from "./fsx.js";

export type KeyKind = "maker-recovery" | "guardian" | "signing" | "user";

export interface EncryptionKeyFile {
  heirware_key: "0.1";
  kind: "maker-recovery" | "guardian" | "user";
  id: string;
  created_at: string;
  identity: string;
  recipient: string;
}

export interface SigningKeyFile {
  heirware_key: "0.1";
  kind: "signing";
  id: string;
  created_at: string;
  secret_key: string;
  public_key: string;
}

export type KeyFile = EncryptionKeyFile | SigningKeyFile;

export async function saveKey(path: string, key: KeyFile): Promise<void> {
  await writeSecret(path, JSON.stringify(key, null, 2) + "\n");
}

export async function loadKey(path: string, kind: "signing"): Promise<SigningKeyFile>;
export async function loadKey(path: string, kind: EncryptionKeyFile["kind"]): Promise<EncryptionKeyFile>;
export async function loadKey(path: string, kind: KeyKind): Promise<KeyFile> {
  const k = await readJson<KeyFile>(path);
  if (k.heirware_key !== "0.1") throw new Error(`${path} is not a Heirware key file`);
  if (k.kind !== kind) throw new Error(`${path} is a ${k.kind} key, expected ${kind}`);
  return k;
}

export async function loadEncryptionKey(path: string): Promise<EncryptionKeyFile> {
  const k = await readJson<KeyFile>(path);
  if (k.heirware_key !== "0.1" || k.kind === "signing") throw new Error(`${path} is not an encryption key file`);
  return k;
}
