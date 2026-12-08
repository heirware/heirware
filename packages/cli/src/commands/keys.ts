import { join } from "node:path";
import { generateEncryptionKeyPair, generateSigningKeyPair, identityToWords } from "@heirware/core";
import { writeJson } from "../util/fsx.js";
import { saveKey } from "../util/keyfile.js";
import { bold, info, ok, warn } from "../util/log.js";

export interface GuardianCard {
  heirware_guardian_card: "0.1";
  id: string;
  name: string;
  kind: "user_rep" | "nonprofit" | "library" | "developer" | "other";
  recipient: string;
  contact?: string;
}

export async function keygen(
  type: string,
  opts: { id: string; out: string; name?: string; kind?: GuardianCard["kind"]; contact?: string; words?: boolean },
): Promise<void> {
  const created_at = new Date().toISOString();
  if (type === "signing") {
    const k = generateSigningKeyPair();
    const path = join(opts.out, `${opts.id}.signing.heirware-key.json`);
    await saveKey(path, { heirware_key: "0.1", kind: "signing", id: opts.id, created_at, secret_key: k.secretKey, public_key: k.publicKey });
    ok(`Signing key written to ${path}`);
    info(`public key: ${k.publicKey}`);
    return;
  }
  if (type !== "maker-recovery" && type !== "guardian") throw new Error(`Unknown key type "${type}" (use signing, maker-recovery or guardian)`);
  const k = await generateEncryptionKeyPair();
  const path = join(opts.out, `${opts.id}.${type}.heirware-key.json`);
  await saveKey(path, { heirware_key: "0.1", kind: type, id: opts.id, created_at, identity: k.identity, recipient: k.recipient });
  ok(`${type} key written to ${path} (secret: keep it safe, never commit it)`);

  if (type === "guardian") {
    const card: GuardianCard = {
      heirware_guardian_card: "0.1",
      id: opts.id,
      name: opts.name ?? opts.id,
      kind: opts.kind ?? "other",
      recipient: k.recipient,
      ...(opts.contact ? { contact: opts.contact } : {}),
    };
    const cardPath = join(opts.out, `${opts.id}.guardian-card.json`);
    await writeJson(cardPath, card);
    ok(`Public guardian card written to ${cardPath}: send this (only this) to the maker`);
  }
  if (type === "maker-recovery") {
    warn("Keep the maker recovery key OFFLINE (paper, hardware key, password manager). It is not needed on any server.");
    if (opts.words) {
      console.log(`\n${bold("Recovery words (write these down, in order):")}\n${identityToWords(k.identity)}\n`);
    }
  }
}
