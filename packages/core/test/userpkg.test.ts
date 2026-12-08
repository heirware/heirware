import { describe, expect, it } from "vitest";
import {
  generateEncryptionKeyPair, identityToWords, openUserPackageWithWords, sealUserPackage, userHandle,
} from "../src/index.js";

describe("user data packages", () => {
  it("a user opens their own package with 24 words; the handle reveals nothing", async () => {
    const user = await generateEncryptionKeyPair();
    const ct = await sealUserPackage(
      { heirware_user_package: "0.1", will_id: "example-app", exported_at: "2026-12-08T00:00:00Z", data: { notes: ["hi"] } },
      user.recipient,
    );
    const { pkg, handle } = await openUserPackageWithWords(ct, identityToWords(user.identity));
    expect(pkg.data).toEqual({ notes: ["hi"] });
    expect(handle).toBe(userHandle(user.recipient));
    expect(handle).toMatch(/^[0-9a-f]{64}$/);
  });

  it("someone else's words cannot open it", async () => {
    const user = await generateEncryptionKeyPair();
    const other = await generateEncryptionKeyPair();
    const ct = await sealUserPackage(
      { heirware_user_package: "0.1", will_id: "x", exported_at: "2026-12-08T00:00:00Z", data: 1 },
      user.recipient,
    );
    await expect(openUserPackageWithWords(ct, identityToWords(other.identity))).rejects.toThrow();
  });
});
