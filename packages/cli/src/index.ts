#!/usr/bin/env node
import { Command, Option } from "commander";
import { drill } from "./commands/drill.js";
import { bundleCmd, listCmd, mirrorCmd, recoverCmd, releaseCmd, sealCmd, verifyCmd } from "./commands/escrow.js";
import { keygen } from "./commands/keys.js";
import { restoreCmd } from "./commands/restore.js";
import { snapshotCreate, snapshotList, snapshotOpen } from "./commands/snapshot.js";
import { userExport, userKeygen, userOpen } from "./commands/user.js";
import { initWill, signWillFile, validateWill } from "./commands/will.js";
import { fail } from "./util/log.js";

const program = new Command()
  .name("heirware")
  .description("Software and data that outlive the company that made them.")
  .version("0.1.0");

const collect = (v: string, prev: string[] = []) => [...prev, v];
const ENV = ["--env <file>", "env file with this store's S3 settings (e.g. ~/.config/heirware/r2.env)"] as const;
const WILL = ["--will <file|url>", "the maker's published will: only bundles signed by its key are trusted"] as const;
const UNSIGNED = ["--allow-unsigned", "also open unsigned (pre-0.2 test) bundles"] as const;

program
  .command("keygen")
  .description("create a key: signing (maker), maker-recovery (offline), or guardian")
  .argument("<type>", "signing | maker-recovery | guardian")
  .requiredOption("--id <id>", "key id, e.g. 'maker' or a guardian id")
  .option("--out <dir>", "folder for key files (keep secret keys out of git)", ".heirware/keys")
  .option("--name <name>", "guardian display name")
  .addOption(new Option("--kind <kind>", "guardian kind").choices(["user_rep", "nonprofit", "library", "developer", "other"]))
  .option("--contact <contact>", "guardian contact")
  .option("--words", "also print maker recovery key as 24 words")
  .action((type, o) => keygen(type, o));

program
  .command("init")
  .description("write a new will (heirware.json)")
  .option("--out <file>", "will file", "heirware.json")
  .requiredOption("--id <id>", "will id, e.g. agencross")
  .requiredOption("--maker <name>", "legal name of the company or person")
  .requiredOption("--jurisdiction <cc>", "ISO country code, e.g. GB or NG")
  .requiredOption("--contact <contact>", "email or URL for will-related contact")
  .requiredOption("--app-name <name>", "app name")
  .addOption(new Option("--kind <kind>", "app kind").choices(["web", "api", "mobile", "desktop", "device"]).default("web"))
  .option("--url <url>", "app URL (repeatable)", collect)
  .option("--licence <spdx>", "licence the code converts to on release", "Apache-2.0")
  .requiredOption("--signing-key <file>", "maker signing key file")
  .option("--recovery-key <file>", "maker recovery key file (turns on recovery mode; only its PUBLIC key is written)")
  .requiredOption("--guardian-card <file>", "guardian card (repeat for each guardian)", collect)
  .option("--threshold <n>", "guardians needed to release", (v) => parseInt(v, 10))
  .requiredOption("--escrow <uri>", "escrow location (repeatable): s3://bucket/prefix or file://path", collect)
  .option("--domain <domain>", "domain to watch (repeatable)", collect)
  .option("--companies-house <number>", "UK company number")
  .option("--cac <number>", "Nigeria CAC registration number")
  .action((o) => initWill(o));

program
  .command("validate")
  .description("check a will against the spec and verify its signature")
  .argument("[will]", "will file", "heirware.json")
  .action(async (p) => {
    if (!(await validateWill(p))) process.exitCode = 1;
  });

program
  .command("sign")
  .description("sign a will with the maker's signing key")
  .argument("[will]", "will file", "heirware.json")
  .requiredOption("--key <file>", "maker signing key file")
  .option("--out <file>", "write the signed will elsewhere")
  .action((p, o) => signWillFile(p, o));

program
  .command("bundle")
  .description("build a code bundle: source + Docker images + docs + manifest")
  .option("--will <file>", "will file", "heirware.json")
  .option("--src <dir>", "app source folder", ".")
  .option("--image <name>", "Docker image to include (repeatable)", collect)
  .option("--docs <dir>", "docs folder to include (e.g. CodeArchy output)")
  .requiredOption("--out <file>", "output .tar.gz")
  .action(async (o) => void (await bundleCmd(o)));

program
  .command("seal")
  .description("encrypt a bundle, split its key among guardians, and upload to escrow")
  .option("--will <file>", "will file", "heirware.json")
  .requiredOption("--bundle <file>", "bundle .tar.gz")
  .requiredOption("--to <uri>", "escrow: s3://bucket/prefix (R2/B2) or file://path")
  .requiredOption("--signing-key <file>", "maker signing key file (signs the seal record)")
  .option(...ENV)
  .action(async (o) => void (await sealCmd(o)));

program
  .command("verify")
  .description("check an escrowed bundle is intact (no keys needed)")
  .requiredOption("--from <uri>", "escrow location")
  .requiredOption("--will-id <id>", "will id")
  .option("--bundle <id>", "bundle id (default: latest signed by the maker)")
  .option(...WILL)
  .option(...UNSIGNED)
  .option(...ENV)
  .action(async (o) => {
    if (!(await verifyCmd(o))) process.exitCode = 1;
  });

program
  .command("list")
  .description("list escrowed bundles for a will, with who signed each one")
  .requiredOption("--from <uri>", "escrow location")
  .requiredOption("--will-id <id>", "will id")
  .option(...WILL)
  .option(...ENV)
  .action((o) => listCmd(o));

program
  .command("mirror")
  .description("copy escrow to a second provider (e.g. R2 → B2) and check every copy")
  .requiredOption("--from <uri>", "source escrow")
  .requiredOption("--to <uri>", "target escrow")
  .option("--from-env <file>", "env file with the source's S3 settings")
  .option("--to-env <file>", "env file with the target's S3 settings")
  .option("--will-id <id>", "only this will (default: everything under the source)")
  .option("--dry-run", "show what would be copied")
  .action(async (o) => {
    if (!(await mirrorCmd(o))) process.exitCode = 1;
  });

program
  .command("release")
  .description("company died: open the bundle with a quorum of guardian keys")
  .requiredOption("--from <uri>", "escrow location")
  .requiredOption("--will-id <id>", "will id")
  .option("--bundle <id>", "bundle id (default: latest signed by the maker)")
  .requiredOption("--guardian-key <file>", "a guardian's key file (repeat for each guardian)", collect)
  .requiredOption("--out <dir>", "where to extract")
  .option(...WILL)
  .option(...UNSIGNED)
  .option(...ENV)
  .action((o) => releaseCmd(o));

program
  .command("recover")
  .description("company hacked: open the bundle with the maker's offline recovery key")
  .requiredOption("--from <uri>", "escrow location")
  .requiredOption("--will-id <id>", "will id")
  .option("--bundle <id>", "bundle id from BEFORE the breach (default: latest signed by the maker)")
  .requiredOption("--recovery-key <file>", "maker recovery key file")
  .requiredOption("--out <dir>", "where to extract")
  .option(...WILL)
  .option(...UNSIGNED)
  .option(...ENV)
  .action((o) => recoverCmd(o));

program
  .command("restore")
  .description("verify an opened bundle, load its images, and (with --run) start it")
  .argument("<dir>", "folder from release/recover")
  .option("--run", "run docker compose up")
  .option("--project <name>", "docker compose project name")
  .option("--after-hack", "print the post-hack checklist")
  .action((d, o) => restoreCmd(d, o));

const user = program.command("user").description("per-user data packages");
user.command("keygen").description("create a user's key and 24 recovery words").action(() => userKeygen());
user
  .command("export")
  .description("encrypt one user's data to their key and upload it")
  .requiredOption("--to <uri>", "escrow location")
  .requiredOption("--will-id <id>", "will id")
  .requiredOption("--recipient <age1…>", "the user's public key")
  .requiredOption("--data <file>", "JSON file with the user's data")
  .option(...ENV)
  .action(async (o) => void (await userExport(o)));
user
  .command("open")
  .description("open your own data with your 24 recovery words")
  .requiredOption("--from <uri>", "escrow location")
  .requiredOption("--will-id <id>", "will id")
  .requiredOption("--words <words>", "your 24 recovery words, in quotes")
  .option("--out <file>", "save to a file instead of printing")
  .option(...ENV)
  .action(async (o) => void (await userOpen(o)));

const snapshot = program
  .command("snapshot")
  .description("maker snapshots: full database dumps only the maker's OFFLINE recovery key can open (for recovery after a hack)");
snapshot
  .command("create")
  .description("encrypt a database dump to the maker's recovery key, sign it, and upload it")
  .requiredOption("--file <path>", "the dump file, or - to read it from a pipe (mysqldump … | heirware snapshot create --file - …)")
  .option("--will <file>", "will file", "heirware.json")
  .requiredOption("--to <uri>", "escrow location")
  .requiredOption("--signing-key <file>", "maker signing key file (signs the snapshot record)")
  .option("--label <text>", "a note, e.g. nightly")
  .option(...ENV)
  .action(async (o) => void (await snapshotCreate(o)));
snapshot
  .command("list")
  .description("list snapshots, with when they were taken and who signed them")
  .requiredOption("--from <uri>", "escrow location")
  .requiredOption("--will-id <id>", "will id")
  .option(...WILL)
  .option(...ENV)
  .action((o) => snapshotList(o));
snapshot
  .command("open")
  .description("decrypt a snapshot with the maker's offline recovery key")
  .requiredOption("--from <uri>", "escrow location")
  .requiredOption("--will-id <id>", "will id")
  .requiredOption("--recovery-key <file>", "maker recovery key file")
  .requiredOption("--out <file>", "where to write the dump (created readable only by you)")
  .option("--snapshot <id>", "a specific snapshot")
  .option("--before <time>", "the newest snapshot taken before this time (ISO 8601), e.g. just before a breach")
  .option(...WILL)
  .option(...ENV)
  .action(async (o) => void (await snapshotOpen(o)));

program
  .command("drill")
  .description("run a full local fire drill: hack → recover, death → release")
  .addOption(new Option("--scenario <s>", "which story").choices(["hack", "death", "both"]).default("both"))
  .option("--src <dir>", "app to use (default: examples/notes-app)")
  .option("--keep", "keep the drill workspace")
  .action((o) => drill(o));

program.parseAsync().catch((e: Error) => {
  fail(e.message);
  process.exitCode = 1;
});
