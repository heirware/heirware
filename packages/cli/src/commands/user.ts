import { readFile, writeFile } from "node:fs/promises";
import {
  generateEncryptionKeyPair, identityToWords, openUserPackageWithWords, recipientOf,
  sealUserPackage, userHandle, wordsToIdentity, type UserPackage,
} from "@heirware/core";
import { bold, info, ok } from "../util/log.js";
import { layout, openStore } from "../util/store.js";

export async function userKeygen() {
  const k = await generateEncryptionKeyPair();
  console.log(`\n${bold("Your 24 recovery words (write them down, in order; anyone with them can read your data):")}\n${identityToWords(k.identity)}\n`);
  console.log(`${bold("Your public key (give this to the app):")}\n${k.recipient}\n`);
}

export async function userExport(opts: { to: string; willId: string; recipient: string; data: string; env?: string }): Promise<string> {
  const data = JSON.parse(await readFile(opts.data, "utf8"));
  const exported_at = new Date().toISOString();
  const pkg: UserPackage = { heirware_user_package: "0.1", will_id: opts.willId, exported_at, data };
  const handle = userHandle(opts.recipient);
  const stamp = exported_at.replace(/[-:.]/g, "");
  await openStore(opts.to, { env: opts.env }).putBytes(layout.user(opts.willId, handle, stamp), await sealUserPackage(pkg, opts.recipient));
  ok(`Exported user package ${handle.slice(0, 12)}… (${stamp})`);
  return handle;
}

export async function userOpen(opts: { from: string; willId: string; words: string; out?: string; env?: string }): Promise<UserPackage> {
  const store = openStore(opts.from, { env: opts.env });
  const handle = userHandle(await recipientOf(wordsToIdentity(opts.words)));
  const stamps = await store.listDirs(layout.userDir(opts.willId, handle));
  const latest = stamps.at(-1);
  if (!latest) throw new Error("No data found for these recovery words");
  const { pkg } = await openUserPackageWithWords(await store.getBytes(layout.user(opts.willId, handle, latest)), opts.words);
  ok(`Opened your data exported at ${pkg.exported_at}`);
  if (opts.out) {
    await writeFile(opts.out, JSON.stringify(pkg.data, null, 2) + "\n");
    info(`Saved to ${opts.out}`);
  } else {
    console.log(JSON.stringify(pkg.data, null, 2));
  }
  return pkg;
}
