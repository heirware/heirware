import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newBundleId, signWill, type Will } from "@heirware/core";
import { bundleCmd, mirrorCmd, releaseCmd, sealCmd, verifyCmd } from "../src/commands/escrow.js";
import { keygen } from "../src/commands/keys.js";
import { initWill, signWillFile } from "../src/commands/will.js";
import { selectBundle } from "../src/lib/trust.js";
import { readJson, writeJson } from "../src/util/fsx.js";
import { loadKey } from "../src/util/keyfile.js";
import { setQuiet } from "../src/util/log.js";
import { layout, openStore, parseEnvFile, pickOriginal } from "../src/util/store.js";

let ws: string;
const quiet = async <T>(fn: () => Promise<T>): Promise<T> => {
  const log = console.log;
  console.log = () => {};
  setQuiet(true);
  try {
    return await fn();
  } finally {
    console.log = log;
    setQuiet(false);
  }
};

/** A maker with a signed will, 5 guardians and one app folder. */
async function maker(dir: string) {
  const keys = join(dir, "keys");
  await keygen("signing", { id: "maker", out: keys });
  await keygen("maker-recovery", { id: "maker", out: keys });
  for (const id of ["g1", "g2", "g3", "g4", "g5"]) await keygen("guardian", { id, out: keys, name: id, kind: id === "g1" ? "user_rep" : "library" });
  const willPath = join(dir, "heirware.json");
  await initWill({
    out: willPath, id: "app", maker: "Test Ltd", jurisdiction: "GB", contact: "t@example.org", appName: "App", kind: "web",
    licence: "Apache-2.0", signingKey: join(keys, "maker.signing.heirware-key.json"),
    recoveryKey: join(keys, "maker.maker-recovery.heirware-key.json"),
    guardianCard: ["g1", "g2", "g3", "g4", "g5"].map((g) => join(keys, `${g}.guardian-card.json`)), threshold: 3,
    escrow: ["file:///tmp/a", "file:///tmp/b"],
  });
  await signWillFile(willPath, { key: join(keys, "maker.signing.heirware-key.json") });
  const src = join(dir, "src");
  await mkdir(src, { recursive: true });
  await writeFile(join(src, "server.js"), "console.log('real app')\n");
  const bundle = join(dir, "bundle.tar.gz");
  await bundleCmd({ will: willPath, src, out: bundle });
  return { keys, willPath, bundle, signingKey: join(keys, "maker.signing.heirware-key.json"), g: (id: string) => join(keys, `${id}.guardian.heirware-key.json`) };
}

/** Seal a fake bundle under the same will id, signed by an attacker's key, with a newer id. */
async function fake(dir: string, willPath: string, escrow: string) {
  const keys = join(dir, "attacker");
  await keygen("signing", { id: "attacker", out: keys });
  const k = await loadKey(join(keys, "attacker.signing.heirware-key.json"), "signing");
  const real = await readJson<Will>(willPath);
  const { signature: _s, ...unsigned } = real;
  const fakeWill = join(dir, "fake-will.json");
  await writeJson(fakeWill, signWill({ ...unsigned, maker: { ...real.maker, signing_key: k.public_key } }, k.secret_key));
  const src = join(dir, "evil");
  await mkdir(src, { recursive: true });
  await writeFile(join(src, "backdoor.js"), "evil\n");
  const bundle = join(dir, "evil.tar.gz");
  await bundleCmd({ will: fakeWill, src, out: bundle });
  return sealCmd({ will: fakeWill, bundle, to: escrow, signingKey: join(keys, "attacker.signing.heirware-key.json"), bundleId: newBundleId(new Date(Date.now() + 3_600_000)) });
}

beforeAll(async () => {
  ws = await mkdtemp(join(tmpdir(), "heirware-trust-"));
});
afterAll(async () => {
  await rm(ws, { recursive: true, force: true });
});

describe("signed seals", () => {
  it("seal refuses a signing key that isn't the will's", async () => {
    await quiet(async () => {
      const m = await maker(join(ws, "s0"));
      await keygen("signing", { id: "other", out: join(ws, "s0", "k2") });
      await expect(
        sealCmd({ will: m.willPath, bundle: m.bundle, to: join(ws, "s0", "escrow"), signingKey: join(ws, "s0", "k2", "other.signing.heirware-key.json") }),
      ).rejects.toThrow(/not the maker's signing key/);
    });
  });

  it("a fake newer bundle is ignored when the maker's will is given, and opening it is impossible", async () => {
    await quiet(async () => {
      const dir = join(ws, "s1");
      const m = await maker(dir);
      const escrow = join(dir, "escrow");
      const real = await sealCmd({ will: m.willPath, bundle: m.bundle, to: escrow, signingKey: m.signingKey });
      const evil = await fake(dir, m.willPath, escrow);
      const store = openStore(escrow);
      const trustedWill = await readJson<Will>(m.willPath);
      const sel = await selectBundle(store, "app", { trustedWill });
      expect(sel.seal.bundle_id).toBe(real.bundle_id);
      expect(sel.skipped.join(" ")).toMatch(new RegExp(`${evil.bundle_id}: signed by another key`));
      // Asking for the fake bundle by id is refused too.
      await expect(selectBundle(store, "app", { trustedWill, bundle: evil.bundle_id })).rejects.toThrow(/No bundle .* signed by the maker/);
      // Release through the CLI opens the real app.
      const out = join(dir, "out");
      await releaseCmd({ from: escrow, willId: "app", will: m.willPath, guardianKey: [m.g("g1"), m.g("g2"), m.g("g3")], out });
      expect(await readFile(join(out, "source", "server.js"), "utf8")).toMatch(/real app/);
    });
  });

  it("without --will, bundles signed by two different keys stop everything", async () => {
    await quiet(async () => {
      const dir = join(ws, "s2");
      const m = await maker(dir);
      const escrow = join(dir, "escrow");
      await sealCmd({ will: m.willPath, bundle: m.bundle, to: escrow, signingKey: m.signingKey });
      await fake(dir, m.willPath, escrow);
      await expect(selectBundle(openStore(escrow), "app", {})).rejects.toThrow(/POSSIBLE FAKE BUNDLES/);
      expect(await verifyCmd({ from: escrow, willId: "app", will: m.willPath })).toBe(true);
    });
  });

  it("unsigned (0.1) bundles are refused unless --allow-unsigned", async () => {
    await quiet(async () => {
      const dir = join(ws, "s3");
      const m = await maker(dir);
      const escrow = join(dir, "escrow");
      const seal = await sealCmd({ will: m.willPath, bundle: m.bundle, to: escrow, signingKey: m.signingKey });
      // Rewrite it as an old unsigned seal (straight on disk, as a 0.1 tool would have written it).
      const p = join(escrow, ...layout.seal("app", seal.bundle_id).split("/"));
      const { signature: _s, will_sha256: _w, shares_sha256: _h, ...old } = seal;
      await writeFile(p, JSON.stringify({ ...old, heirware_seal: "0.1" }));
      await expect(selectBundle(openStore(escrow), "app", {})).rejects.toThrow(/allow-unsigned/);
      const sel = await selectBundle(openStore(escrow), "app", { allowUnsigned: true });
      expect(sel.seal.bundle_id).toBe(seal.bundle_id);
    });
  });

  it("a genuine seal copied into another bundle folder, or a swapped will.json, is rejected", async () => {
    await quiet(async () => {
      const dir = join(ws, "s4");
      const m = await maker(dir);
      const escrow = join(dir, "escrow");
      const seal = await sealCmd({ will: m.willPath, bundle: m.bundle, to: escrow, signingKey: m.signingKey });
      const store = openStore(escrow);
      const copyId = newBundleId(new Date(Date.now() + 3_600_000));
      await store.putBytes(layout.seal("app", copyId), await store.getBytes(layout.seal("app", seal.bundle_id)));
      const sel = await selectBundle(store, "app", {});
      expect(sel.seal.bundle_id).toBe(seal.bundle_id);
      expect(sel.skipped.join(" ")).toMatch(/belongs to another will or bundle/);
      // Swap the stored will (on disk, as a versioned-bucket "newer version" would).
      const willFile = join(escrow, ...layout.will("app", seal.bundle_id).split("/"));
      const w = JSON.parse(await readFile(willFile, "utf8"));
      await writeFile(willFile, JSON.stringify({ ...w, threshold: 1 }, null, 2));
      await expect(selectBundle(store, "app", { bundle: seal.bundle_id })).rejects.toThrow(/does not match the signed seal/);
    });
  });
});

describe("versioned buckets (B2): the original wins", () => {
  const t = (s: number) => new Date(Date.UTC(2026, 11, 9, 12, 0, s));
  it("reads the oldest real version and reports anything added on top", () => {
    const r = pickOriginal("k", [
      { versionId: "v2", lastModified: t(5), isDeleteMarker: false, size: 9 },
      { versionId: "v1", lastModified: t(1), isDeleteMarker: false, size: 5 },
      { versionId: "dm", lastModified: t(9), isDeleteMarker: true },
    ]);
    expect(r.original?.versionId).toBe("v1");
    expect(r.alerts).toHaveLength(2);
    expect(r.alerts.join(" ")).toMatch(/1 newer version/);
    expect(r.alerts.join(" ")).toMatch(/delete marker/);
  });
  it("a single untouched version raises no alert; only markers means no data", () => {
    expect(pickOriginal("k", [{ versionId: "v1", lastModified: t(1), isDeleteMarker: false }]).alerts).toEqual([]);
    const gone = pickOriginal("k", [{ versionId: "dm", lastModified: t(1), isDeleteMarker: true }]);
    expect(gone.original).toBeNull();
  });
});

describe("env files and mirror", () => {
  it("parses env files", () => {
    expect(parseEnvFile("# c\nexport A=1\nB = \"two\"\nC='3'\n\nbad line\n")).toEqual({ A: "1", B: "two", C: "3" });
  });

  it("mirrors escrow, re-checks every copy, never overwrites, and flags mismatches", async () => {
    await quiet(async () => {
      const dir = join(ws, "m");
      const m = await maker(dir);
      const a = join(dir, "a");
      const b = join(dir, "b");
      const seal = await sealCmd({ will: m.willPath, bundle: m.bundle, to: a, signingKey: m.signingKey });
      expect(await mirrorCmd({ from: a, to: b, dryRun: true })).toBe(true);
      expect((await openStore(b).listKeys(""))).toEqual([]);
      expect(await mirrorCmd({ from: a, to: b })).toBe(true);
      expect(await verifyCmd({ from: b, willId: "app", will: m.willPath })).toBe(true);
      expect(await mirrorCmd({ from: a, to: b })).toBe(true); // second run: everything already there
      // A different file already at the target is reported, not overwritten.
      const shareAtB = join(b, ...layout.share("app", seal.bundle_id, "g1").split("/"));
      await writeFile(shareAtB, "x");
      expect(await mirrorCmd({ from: a, to: b })).toBe(false);
      expect(await readFile(shareAtB, "utf8")).toBe("x");
    });
  }, 30_000);
});
