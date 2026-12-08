import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkWill, signWill, verifyWillSignature, willSchema } from "../src/index.js";
import { makeWill } from "./helpers.js";

describe("will", () => {
  it("a complete unsigned will is valid, with a warning to sign it", async () => {
    const { will } = await makeWill();
    const r = checkWill(will);
    expect(r.errors).toEqual([]);
    expect(r.valid).toBe(true);
    expect(r.signed).toBe(false);
    expect(r.warnings.join(" ")).toMatch(/not signed/);
  });

  it("sign → verify, and any change breaks the signature", async () => {
    const { will, signingSecret } = await makeWill();
    const signed = signWill(will, signingSecret);
    expect(verifyWillSignature(signed)).toBe(true);
    expect(checkWill(signed).valid).toBe(true);
    const tampered = { ...signed, commitments: { ...signed.commitments, export_window_days: 30 } };
    expect(verifyWillSignature(tampered)).toBe(false);
    expect(checkWill(tampered).valid).toBe(false);
  });

  it("refuses to sign with a key that isn't the maker's", async () => {
    const { will } = await makeWill();
    const other = await makeWill();
    expect(() => signWill(will, other.signingSecret)).toThrow(/does not match/);
  });

  it("the no-data-sale promise cannot be switched off", async () => {
    const { will } = await makeWill();
    const r = checkWill({ ...will, commitments: { ...will.commitments, no_data_sale: false } });
    expect(r.valid).toBe(false);
  });

  it("threshold cannot exceed the number of guardians", async () => {
    const { will } = await makeWill();
    const r = checkWill({ ...will, threshold: 6 });
    expect(r.valid).toBe(false);
    expect(r.errors.join(" ")).toMatch(/threshold/);
  });

  it("recovery mode needs the maker's recovery key", async () => {
    const { will } = await makeWill();
    const { recovery_recipient: _r, ...maker } = will.maker;
    const r = checkWill({ ...will, maker });
    expect(r.valid).toBe(false);
    expect(r.errors.join(" ")).toMatch(/recovery_recipient/);
  });

  it("needs at least 3 guardians", async () => {
    const { will } = await makeWill();
    expect(checkWill({ ...will, guardians: will.guardians.slice(0, 2), threshold: 2 }).valid).toBe(false);
  });

  it("spec/will.schema.json matches the TypeScript schema", () => {
    const onDisk = JSON.parse(readFileSync(new URL("../../../spec/will.schema.json", import.meta.url), "utf8"));
    expect(onDisk).toEqual(JSON.parse(JSON.stringify(willSchema)));
  });
});
