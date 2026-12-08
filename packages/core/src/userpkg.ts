/**
 * Per-user data packages.
 *
 * Each user's data is encrypted to *that user's* key. Escrow nodes store it
 * under an opaque handle derived from the user's public key, so a node never
 * learns who the user is and can never read the data.
 */
import { decryptBytes, encryptBytes } from "./envelope.js";
import { fromUtf8, sha256Hex } from "./encoding.js";
import { recipientOf, wordsToIdentity } from "./keys.js";

export interface UserPackage {
  heirware_user_package: "0.1";
  will_id: string;
  exported_at: string;
  /** Free-form app data in documented, open formats. */
  data: unknown;
  /** Optional JSON Schema describing `data`. */
  schema?: unknown;
}

/** Where a user's package lives in escrow. Derived only from their public key. */
export function userHandle(userRecipient: string): string {
  return sha256Hex(`heirware-user-handle-v1:${userRecipient.trim()}`);
}

export async function sealUserPackage(pkg: UserPackage, userRecipient: string): Promise<Uint8Array> {
  return encryptBytes(JSON.stringify(pkg), [userRecipient]);
}

/** Open a package with the user's 24 recovery words. Runs entirely on the user's device. */
export async function openUserPackageWithWords(
  ciphertext: Uint8Array,
  words: string,
): Promise<{ pkg: UserPackage; handle: string }> {
  const identity = wordsToIdentity(words);
  const handle = userHandle(await recipientOf(identity));
  const pkg = JSON.parse(fromUtf8(await decryptBytes(ciphertext, [identity]))) as UserPackage;
  if (pkg.heirware_user_package !== "0.1") throw new Error("Unsupported user package version");
  return { pkg, handle };
}
