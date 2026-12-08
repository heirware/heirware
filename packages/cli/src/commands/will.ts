import { readFile } from "node:fs/promises";
import { checkWill, signWill, type Will } from "@heirware/core";
import { exists, readJson, writeJson } from "../util/fsx.js";
import { loadKey } from "../util/keyfile.js";
import { fail, info, ok, warn } from "../util/log.js";
import type { GuardianCard } from "./keys.js";

export async function initWill(opts: {
  out: string;
  id: string;
  maker: string;
  jurisdiction: string;
  contact: string;
  appName: string;
  kind: Will["apps"][number]["kind"];
  url?: string[];
  licence: string;
  signingKey: string;
  recoveryKey?: string;
  guardianCard: string[];
  threshold?: number;
  escrow: string[];
  domain?: string[];
  companiesHouse?: string;
  cac?: string;
}): Promise<void> {
  if (await exists(opts.out)) throw new Error(`${opts.out} already exists (refusing to overwrite a will)`);
  const signing = await loadKey(opts.signingKey, "signing");
  const recovery = opts.recoveryKey ? await loadKey(opts.recoveryKey, "maker-recovery") : null;
  const cards = await Promise.all(opts.guardianCard.map((p) => readJson<GuardianCard>(p)));
  const threshold = opts.threshold ?? (cards.length >= 5 ? 3 : 2);
  const registry = opts.companiesHouse
    ? { registry: "companies_house" as const, number: opts.companiesHouse }
    : opts.cac
      ? { registry: "cac" as const, number: opts.cac }
      : undefined;

  const will: Will = {
    heirware: "0.1",
    id: opts.id,
    maker: {
      name: opts.maker,
      jurisdiction: opts.jurisdiction.toUpperCase(),
      ...(registry ? { company_registry: registry } : {}),
      contact: opts.contact,
      signing_key: signing.public_key,
      ...(recovery ? { recovery_recipient: recovery.recipient } : {}),
    },
    apps: [{ id: "app", name: opts.appName, kind: opts.kind, ...(opts.url?.length ? { urls: opts.url } : {}) }],
    commitments: {
      export_window_days: 365,
      no_data_sale: true,
      licence_on_release: opts.licence,
      self_host_bundle: true,
      no_kill_switch: true,
      recovery_mode: Boolean(recovery),
    },
    dependencies: [],
    guardians: cards.map((c) => ({
      id: c.id,
      name: c.name,
      kind: c.kind,
      recipient: c.recipient,
      ...(c.contact ? { contact: c.contact } : {}),
    })),
    threshold,
    triggers: {
      heartbeat_days: 30,
      grace_days: 14,
      ...(opts.domain?.length ? { domains: opts.domain } : {}),
      company_registry: Boolean(registry),
    },
    escrow: opts.escrow.map((uri) => ({ uri })),
    created_at: new Date().toISOString(),
  };
  await writeJson(opts.out, will);
  ok(`Will written to ${opts.out}`);
  report(checkWill(will));
  info("Next: review it, list external dependencies, then `heirware sign`.");
}

function report(r: ReturnType<typeof checkWill>): void {
  for (const e of r.errors) fail(e);
  for (const w of r.warnings) warn(w);
  if (r.valid) ok(r.signed ? "Will is valid and the signature verifies" : "Will is valid (unsigned)");
}

export async function validateWill(path: string): Promise<boolean> {
  const r = checkWill(JSON.parse(await readFile(path, "utf8")));
  report(r);
  return r.valid;
}

export async function signWillFile(path: string, opts: { key: string; out?: string }): Promise<void> {
  const will = await readJson<Will>(path);
  const key = await loadKey(opts.key, "signing");
  const signed = signWill({ ...will, updated_at: new Date().toISOString() }, key.secret_key);
  const r = checkWill(signed);
  if (!r.valid) {
    report(r);
    throw new Error("Will is not valid; not signed");
  }
  await writeJson(opts.out ?? path, signed);
  ok(`Signed ${opts.out ?? path}`);
  info("Publish it at https://<your-domain>/.well-known/heirware.json");
}
