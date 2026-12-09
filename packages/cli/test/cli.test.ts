import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drill } from "../src/commands/drill.js";
import { buildBundle, isExcluded, verifyExtracted } from "../src/util/bundle.js";
import { openStore } from "../src/util/store.js";
import { setQuiet } from "../src/util/log.js";
import * as tar from "tar";

let ws: string;
beforeAll(async () => {
  ws = await mkdtemp(join(tmpdir(), "heirware-test-"));
});
afterAll(async () => {
  await rm(ws, { recursive: true, force: true });
});

describe("fire drill", () => {
  it("hack → recover and death → release both pass end to end", async () => {
    const log = console.log;
    console.log = () => {};
    try {
      await expect(drill({ scenario: "both" })).resolves.toBeUndefined(); // includes the fake-bundle attack
    } finally {
      console.log = log;
      setQuiet(false);
    }
  }, 60_000);
});

describe("bundles", () => {
  it("never include secrets or junk", () => {
    for (const n of [".env", ".env.production", "server.pem", "id_rsa", "node_modules", ".git", "x.heirware-key.json"]) {
      expect(isExcluded(n, new Set())).toBe(true);
    }
    for (const n of ["server.js", ".env.example", "README.md"]) expect(isExcluded(n, new Set())).toBe(false);
  });

  it("detect any change after extraction", async () => {
    const src = join(ws, "src");
    await mkdir(src, { recursive: true });
    await writeFile(join(src, "a.txt"), "hello");
    await writeFile(join(src, ".heirwareignore"), "private-notes.md\n");
    await writeFile(join(src, "private-notes.md"), "do not bundle");
    const out = join(ws, "b.tar.gz");
    const { manifest } = await buildBundle({ willId: "t", src, outFile: out });
    expect(manifest.files.map((f) => f.path)).not.toContain("source/private-notes.md");
    const dir = join(ws, "x");
    await mkdir(dir);
    await tar.x({ file: out, cwd: dir });
    expect((await verifyExtracted(dir)).ok).toBe(true);
    await writeFile(join(dir, "source", "a.txt"), "tampered");
    const v = await verifyExtracted(dir);
    expect(v.ok).toBe(false);
    expect(v.problems).toContain("changed: source/a.txt");
  });
});

describe("escrow store", () => {
  it("is write-once", async () => {
    const store = openStore(`file://${join(ws, "escrow")}`);
    await store.putBytes("w/bundles/1/seal.json", "{}");
    await expect(store.putBytes("w/bundles/1/seal.json", "{\"evil\":true}")).rejects.toThrow(/write-once/);
    expect(new TextDecoder().decode(await store.getBytes("w/bundles/1/seal.json"))).toBe("{}");
    expect(await store.listDirs("w/bundles")).toEqual(["1"]);
    void readFile;
  });
});
