import { execFileSync } from "node:child_process";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { verifyExtracted } from "../util/bundle.js";
import { exists } from "../util/fsx.js";
import { bold, info, ok, step, warn } from "../util/log.js";

export async function restoreCmd(dir: string, opts: { run?: boolean; afterHack?: boolean; project?: string }) {
  const v = await verifyExtracted(dir);
  if (!v.ok) throw new Error(`Bundle files do not match the manifest:\n  ${v.problems.join("\n  ")}`);
  ok("Bundle verified against its manifest");

  const imagesDir = join(dir, "images");
  if (await exists(imagesDir)) {
    for (const f of (await readdir(imagesDir)).filter((n) => n.endsWith(".tar"))) {
      execFileSync("docker", ["load", "-i", join(imagesDir, f)], { stdio: "inherit" });
      ok(`Loaded image from ${f}`);
    }
  }

  const source = join(dir, "source");
  const compose = ["compose.yaml", "compose.yml", "docker-compose.yml", "docker-compose.yaml"].find((n) => v.manifest.files.some((f) => f.path === `source/${n}`));
  if (compose && opts.run) {
    const args = ["compose", "-f", join(source, compose), ...(opts.project ? ["-p", opts.project] : []), "up", "-d", "--build"];
    execFileSync("docker", args, { stdio: "inherit", cwd: source });
    ok("App started with docker compose");
  } else if (compose) {
    info(`Start it with: docker compose -f ${join(source, compose)} up -d --build   (or re-run with --run)`);
  } else {
    warn("No compose file in the bundle: see source/README and docs/ for how to run it.");
  }
  info("Restore each user's data with the app's import tool (heirware user open → app import).");

  if (opts.afterHack) {
    step("After a hack: before going live");
    for (const line of [
      "Rotate EVERY secret: database passwords, API keys, OAuth client secrets, JWT/session signing keys, webhook secrets.",
      "Revoke the old cloud credentials and any tokens the attacker could have seen.",
      "Deploy on fresh infrastructure; do not reuse the compromised servers or images.",
      "Restore data from a snapshot taken BEFORE the breach; compare with the incident timeline.",
      "Tell users what happened (data-protection law may require it, e.g. 72 hours under UK/EU GDPR).",
    ]) console.log(`  ${bold("□")} ${line}`);
  }
}
