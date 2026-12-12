/**
 * Fire drill: the whole story, locally, in about a minute.
 *
 *   1. A maker writes and signs a will; five guardians hold key shares.
 *   2. The app's code is bundled and sealed into escrow; users' data is exported.
 *   3. HACK: the server is wiped and a fake, backdoored bundle (and a fake
 *      snapshot) is planted in escrow → the maker ignores the fakes, recovers
 *      the real app, and restores its data from the snapshot before the breach.
 *   4. DEATH: the company is gone → 2 guardians are refused, 3 guardians release
 *      the app, and a user gets their own data back with 24 words.
 */
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateEncryptionKeyPair, identityToWords, newBundleId, signWill, type Will } from "@heirware/core";
import { exists, readJson, writeJson } from "../util/fsx.js";
import { loadKey } from "../util/keyfile.js";
import { bold, green, info, ok, red, say, setDisplayRoot, setQuiet, step } from "../util/log.js";
import { bundleCmd, recoverCmd, releaseCmd, sealCmd, verifyCmd } from "./escrow.js";
import { keygen } from "./keys.js";
import { snapshotCreate, snapshotOpen } from "./snapshot.js";
import { userExport, userOpen } from "./user.js";
import { initWill, signWillFile } from "./will.js";

const DEFAULT_SRC = fileURLToPath(new URL("../../../../examples/notes-app", import.meta.url));

const GUARDIANS = [
  { id: "user-rep-lagos", name: "User representative (Lagos)", kind: "user_rep" },
  { id: "city-library", name: "City library", kind: "library" },
  { id: "digital-rights-ngo", name: "Digital-rights nonprofit", kind: "nonprofit" },
  { id: "peer-developer", name: "Peer developer", kind: "developer" },
  { id: "user-rep-edinburgh", name: "User representative (Edinburgh)", kind: "user_rep" },
] as const;

export async function drill(opts: { scenario: "hack" | "death" | "both"; src?: string; keep?: boolean }): Promise<void> {
  const src = resolve(opts.src ?? DEFAULT_SRC);
  const ws = await mkdtemp(join(tmpdir(), "heirware-drill-"));
  const keys = join(ws, "keys");
  const escrow = join(ws, "escrow");
  const app = join(ws, "live-app");
  const willPath = join(ws, "heirware.json");
  const willId = "notes-app";
  const t0 = Date.now();

  try {
    console.log(bold(`\nHeirware fire drill  (${opts.scenario})`));
    setDisplayRoot(ws);

    step("1. The maker writes a will");
    setQuiet(true);
    await keygen("signing", { id: "maker", out: keys });
    await keygen("maker-recovery", { id: "maker", out: keys });
    for (const g of GUARDIANS) await keygen("guardian", { id: g.id, name: g.name, kind: g.kind, out: keys });
    await initWill({
      out: willPath,
      id: willId,
      maker: "Example Notes Ltd",
      jurisdiction: "GB",
      contact: "will@example.org",
      appName: "Example Notes",
      kind: "web",
      licence: "Apache-2.0",
      signingKey: join(keys, "maker.signing.heirware-key.json"),
      recoveryKey: join(keys, "maker.maker-recovery.heirware-key.json"),
      guardianCard: GUARDIANS.map((g) => join(keys, `${g.id}.guardian-card.json`)),
      threshold: 3,
      escrow: [`file://${escrow}`],
    });
    await signWillFile(willPath, { key: join(keys, "maker.signing.heirware-key.json") });
    setQuiet(false);
    ok("Maker created a signing key and an OFFLINE recovery key");
    ok(`5 guardians created their own keys: ${GUARDIANS.map((g) => g.name).join(", ")}`);
    ok("Will written and signed: any 3 of 5 guardians can release; the maker alone can recover");

    step("2. The app is live; users enrol and their data is exported to escrow");
    await cp(src, app, { recursive: true });
    const notes = await readJson<Array<{ owner: string; text: string }>>(join(app, "data", "notes.json"));
    const owners = [...new Set(notes.map((n) => n.owner))];
    const users: Record<string, string> = {};
    for (const owner of owners) {
      const k = await generateEncryptionKeyPair();
      users[owner] = identityToWords(k.identity);
      const dataFile = join(ws, `${owner}.json`);
      await writeFile(dataFile, JSON.stringify({ owner, notes: notes.filter((n) => n.owner === owner) }));
      await userExport({ to: escrow, willId, recipient: k.recipient, data: dataFile });
      await rm(dataFile);
    }
    info(`${owners.length} users enrolled; each holds their own 24 recovery words`);

    step("3. Every release: bundle → seal → verify");
    const bundleFile = join(ws, "bundle.tar.gz");
    const manifest = await bundleCmd({ will: willPath, src: app, out: bundleFile });
    if (manifest.files.some((f) => /(^|\/)\.env$/.test(f.path))) throw new Error("SECURITY FAILURE: a .env secret was bundled");
    ok("Secrets stayed out: the app's .env file was NOT bundled");
    const signingKey = join(keys, "maker.signing.heirware-key.json");
    await sealCmd({ will: willPath, bundle: bundleFile, to: escrow, signingKey });
    await rm(bundleFile);
    if (!(await verifyCmd({ from: escrow, willId }))) throw new Error("Escrow verification failed");

    step("3b. Every night: a snapshot of the app's database, for the maker alone");
    await snapshotCreate({ will: willPath, file: join(app, "data", "notes.json"), to: escrow, signingKey, label: "nightly" });
    const breach = new Date(Date.now() + 1000);

    if (opts.scenario === "hack" || opts.scenario === "both") {
      step(red("4. HACK: an attacker wipes the server and its backups"));
      await rm(app, { recursive: true, force: true });
      info("live app deleted. Escrow lives elsewhere and is write-once, so the attacker could not delete it");
      await plantFakeBundle({ ws, src, willPath, escrow });
      info("the attacker also planted a NEWER, backdoored bundle and a fake snapshot in escrow, locked to the real guardians and recovery key");
      const out = join(ws, "recovered-after-hack");
      await recoverCmd({ from: escrow, willId, will: willPath, recoveryKey: join(keys, "maker.maker-recovery.heirware-key.json"), out });
      if (await exists(join(out, "source", "backdoor.js"))) throw new Error("SECURITY FAILURE: the fake bundle was restored");
      ok("The fake bundle was ignored: it isn't signed by the maker's key");
      const restored = join(ws, "restored-database.json");
      await snapshotOpen({
        from: escrow, willId, will: willPath, recoveryKey: join(keys, "maker.maker-recovery.heirware-key.json"),
        before: breach.toISOString(), out: restored,
      });
      const back = await readJson<unknown[]>(restored);
      if (back.length !== notes.length) throw new Error(`SECURITY FAILURE: restored ${back.length} notes, expected ${notes.length}`);
      console.log(green(`   → The maker has the real app back, and all ${back.length} notes from before the breach, without anyone else's help.`));
      await cp(join(out, "source"), app, { recursive: true });
    }

    if (opts.scenario === "death" || opts.scenario === "both") {
      step(red("5. DEATH: the company is gone"));
      await rm(app, { recursive: true, force: true });
      info("no maker, no servers. Guardians are asked to vote");
      const g = (id: string) => join(keys, `${id}.guardian.heirware-key.json`);
      try {
        await releaseCmd({ from: escrow, willId, will: willPath, guardianKey: [g("user-rep-lagos"), g("city-library")], out: join(ws, "attempt-2") });
        throw new Error("SECURITY FAILURE: 2 guardians were able to release");
      } catch (e) {
        if ((e as Error).message.startsWith("SECURITY FAILURE")) throw e;
        ok(`Two guardians alone were refused (${(e as Error).message})`);
      }
      const out = join(ws, "released-after-death");
      await releaseCmd({
        from: escrow,
        willId,
        will: willPath,
        guardianKey: [g("user-rep-lagos"), g("digital-rights-ngo"), g("user-rep-edinburgh")],
        out,
      });
      console.log(green("   → The app's code is released for anyone to run."));

      step("6. A user gets their own data back with their 24 words");
      const owner = owners[0]!;
      const pkg = await userOpen({ from: escrow, willId, words: users[owner]!, out: join(ws, `${owner}-my-data.json`) });
      const count = (pkg.data as { notes: unknown[] }).notes.length;
      console.log(green(`   → ${owner} has their ${count} note(s) back. Nobody else could read them.`));
      info(`(code in ${join(out, "source")}; their data in ${join(ws, `${owner}-my-data.json`)})`);
    }

    console.log(bold(green(`\nDrill passed in ${((Date.now() - t0) / 1000).toFixed(1)}s.`)));
  } finally {
    setDisplayRoot(null);
    if (opts.keep) say(`Kept workspace: ${ws}`);
    else await rm(ws, { recursive: true, force: true });
  }
}

/**
 * What an attacker with the maker's escrow upload key could do: build a
 * backdoored copy of the app and seal it to the REAL guardians and recovery
 * key (both public), under a newer bundle id. Only the maker's signature on
 * the seal tells it apart.
 */
async function plantFakeBundle(o: { ws: string; src: string; willPath: string; escrow: string }) {
  setQuiet(true);
  try {
    const attackerKeys = join(o.ws, "attacker-keys");
    await keygen("signing", { id: "attacker", out: attackerKeys });
    const attackerKeyFile = join(attackerKeys, "attacker.signing.heirware-key.json");
    const attacker = await loadKey(attackerKeyFile, "signing");
    const real = await readJson<Will>(o.willPath);
    const { signature: _s, ...unsigned } = real;
    const fakeWill = signWill({ ...unsigned, maker: { ...real.maker, signing_key: attacker.public_key } }, attacker.secret_key);
    const fakeWillPath = join(o.ws, "attacker-will.json");
    await writeJson(fakeWillPath, fakeWill);
    const evilSrc = join(o.ws, "attacker-src");
    await cp(o.src, evilSrc, { recursive: true });
    await writeFile(join(evilSrc, "backdoor.js"), "// sends every user's notes to the attacker\n");
    const evilBundle = join(o.ws, "attacker-bundle.tar.gz");
    await bundleCmd({ will: fakeWillPath, src: evilSrc, out: evilBundle });
    await sealCmd({
      will: fakeWillPath, bundle: evilBundle, to: o.escrow, signingKey: attackerKeyFile,
      bundleId: newBundleId(new Date(Date.now() + 60_000)),
    });
    const fakeDump = join(o.ws, "attacker-dump.json");
    await writeFile(fakeDump, "[]");
    await snapshotCreate({ will: fakeWillPath, file: fakeDump, to: o.escrow, signingKey: attackerKeyFile, snapshotId: newBundleId(new Date(Date.now() + 60_000)) });
  } finally {
    setQuiet(false);
  }
}
