/**
 * Building a code bundle: source + Docker images + docs + manifest, as one tar.gz.
 *
 * Secrets are never bundled: .env files, keys and certificates are excluded,
 * and production secrets must be re-created by whoever restores the app.
 */
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import * as tar from "tar";
import { exists, sha256File, walk, writeJson } from "./fsx.js";

export interface Manifest {
  heirware_manifest: "0.1";
  will_id: string;
  created_at: string;
  source: { from: "git" | "directory"; commit: string | null };
  images: string[];
  files: Array<{ path: string; sha256: string }>;
}

const ALWAYS_EXCLUDE = new Set([
  "node_modules", ".git", ".heirware", ".venv", "venv", "__pycache__", ".DS_Store", "dist", "build", ".next",
]);
const SECRET_PATTERNS = [/^\.env(\..*)?$/, /\.pem$/, /\.key$/, /\.p12$/, /\.pfx$/, /^id_(rsa|ed25519)/, /\.heirware-key\.json$/];

export function isExcluded(name: string, extra: Set<string>): boolean {
  if (name === ".env.example") return false;
  return ALWAYS_EXCLUDE.has(name) || extra.has(name) || SECRET_PATTERNS.some((r) => r.test(name));
}

async function ignoreList(src: string): Promise<Set<string>> {
  const f = join(src, ".heirwareignore");
  if (!(await exists(f))) return new Set();
  return new Set(
    (await readFile(f, "utf8")).split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")),
  );
}

function gitCommit(src: string): string | null {
  try {
    const opts = { encoding: "utf8" as const, stdio: ["ignore", "pipe", "ignore"] as ["ignore", "pipe", "ignore"] };
    const clean = execFileSync("git", ["-C", src, "status", "--porcelain"], opts).trim() === "";
    if (!clean) return null;
    return execFileSync("git", ["-C", src, "rev-parse", "HEAD"], opts).trim();
  } catch {
    return null;
  }
}

async function copySource(src: string, dest: string): Promise<Manifest["source"]> {
  const commit = gitCommit(src);
  await mkdir(dest, { recursive: true });
  if (commit) {
    // Clean git checkout: bundle exactly the committed tree (no stray local files).
    const archive = join(dest, "..", "source.tar");
    execFileSync("git", ["-C", src, "archive", "--format=tar", "-o", archive, "HEAD"]);
    await tar.x({ file: archive, cwd: dest });
    await rm(archive);
    // Drop anything secret-looking even if it was committed by mistake.
    for (const f of await walk(dest)) {
      if (f.split("/").some((part) => isExcluded(part, new Set()))) await rm(join(dest, f));
    }
    return { from: "git", commit };
  }
  const extra = await ignoreList(src);
  await cp(src, dest, { recursive: true, filter: (p) => !isExcluded(basename(p), extra) || p === src });
  return { from: "directory", commit: null };
}

export async function buildBundle(opts: {
  willId: string;
  src: string;
  outFile: string;
  images?: string[];
  docs?: string;
}): Promise<{ manifest: Manifest; outFile: string }> {
  const staging = await mkdtemp(join(tmpdir(), "heirware-bundle-"));
  try {
    const source = await copySource(opts.src, join(staging, "source"));
    const images: string[] = [];
    for (const image of opts.images ?? []) {
      await mkdir(join(staging, "images"), { recursive: true });
      const file = join(staging, "images", `${image.replace(/[^a-zA-Z0-9._-]/g, "_")}.tar`);
      execFileSync("docker", ["save", "-o", file, image], { stdio: "inherit" });
      images.push(image);
    }
    if (opts.docs) await cp(opts.docs, join(staging, "docs"), { recursive: true });

    const files = [];
    for (const path of await walk(staging)) files.push({ path, sha256: await sha256File(join(staging, path)) });
    const manifest: Manifest = {
      heirware_manifest: "0.1",
      will_id: opts.willId,
      created_at: new Date().toISOString(),
      source,
      images,
      files,
    };
    await writeJson(join(staging, "manifest.json"), manifest);
    await tar.c({ gzip: true, file: opts.outFile, cwd: staging, portable: true }, ["."]);
    return { manifest, outFile: opts.outFile };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

/** Re-hash every file of an extracted bundle and compare with its manifest. */
export async function verifyExtracted(dir: string): Promise<{ ok: boolean; problems: string[]; manifest: Manifest }> {
  const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as Manifest;
  const problems: string[] = [];
  const listed = new Set(manifest.files.map((f) => f.path));
  for (const f of manifest.files) {
    const p = join(dir, f.path);
    if (!(await exists(p))) problems.push(`missing: ${f.path}`);
    else if ((await sha256File(p)) !== f.sha256) problems.push(`changed: ${f.path}`);
  }
  for (const f of await walk(dir)) {
    if (f !== "manifest.json" && !listed.has(f)) problems.push(`unexpected: ${f}`);
  }
  return { ok: problems.length === 0, problems, manifest };
}
