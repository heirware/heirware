import { Ajv2020 } from "ajv/dist/2020.js";
import * as formatsModule from "ajv-formats";
import canonicalize from "canonicalize";
import { utf8 } from "./encoding.js";
import { signBytes, signingPublicOf, verifyBytes } from "./keys.js";
import { willSchema } from "./will-schema.js";

// ajv-formats ships CommonJS; find the plugin function under ESM interop.
type FormatsPlugin = (ajv: Ajv2020) => unknown;
const fm = formatsModule as unknown as { default?: FormatsPlugin | { default?: FormatsPlugin } };
const addFormats: FormatsPlugin =
  (typeof fm.default === "function" ? fm.default : fm.default?.default) ?? (formatsModule as unknown as FormatsPlugin);

export type GuardianKind = "user_rep" | "nonprofit" | "library" | "developer" | "other";

export interface Will {
  heirware: "0.1";
  id: string;
  maker: {
    name: string;
    jurisdiction: string;
    company_registry?: { registry: "companies_house" | "cac" | "other"; number: string };
    website?: string;
    contact: string;
    signing_key: string;
    recovery_recipient?: string;
  };
  apps: Array<{
    id: string;
    name: string;
    kind: "web" | "api" | "mobile" | "desktop" | "device";
    urls?: string[];
    store_ids?: { apple?: string; google?: string };
    local_first?: boolean;
  }>;
  commitments: {
    export_window_days: number;
    no_data_sale: true;
    licence_on_release: string;
    self_host_bundle: boolean;
    no_kill_switch: boolean;
    device_keys?: boolean;
    recovery_mode?: boolean;
  };
  dependencies?: Array<{ name: string; purpose: string; substitute?: string }>;
  guardians: Array<{ id: string; name: string; kind: GuardianKind; recipient: string; contact?: string }>;
  threshold: number;
  triggers: {
    heartbeat_days: number;
    grace_days: number;
    domains?: string[];
    company_registry?: boolean;
    app_store?: boolean;
  };
  escrow: Array<{ uri: string; provider?: string }>;
  created_at: string;
  updated_at?: string;
  signature?: { alg: "ed25519"; key: string; value: string };
}

export interface WillReport {
  valid: boolean;
  errors: string[];
  /** Not fatal, but worth fixing before relying on the will. */
  warnings: string[];
  signed: boolean;
  signatureValid: boolean | null;
}

const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);
const validateSchema = ajv.compile(willSchema);

/** RFC 8785 (JCS) canonical JSON — what gets signed. */
export function canonicalJson(value: unknown): string {
  const out = canonicalize(value);
  if (out === undefined) throw new Error("Value cannot be canonicalised");
  return out;
}

function signingPayload(will: Will): Uint8Array {
  const { signature: _ignored, ...unsigned } = will;
  return utf8(canonicalJson(unsigned));
}

export function signWill(will: Will, secretKey: string): Will {
  const key = signingPublicOf(secretKey);
  if (key !== will.maker.signing_key) {
    throw new Error("This secret key does not match maker.signing_key in the will");
  }
  const { signature: _old, ...unsigned } = will;
  return { ...unsigned, signature: { alg: "ed25519", key, value: signBytes(signingPayload(will), secretKey) } };
}

export function verifyWillSignature(will: Will): boolean {
  if (!will.signature) return false;
  if (will.signature.key !== will.maker.signing_key) return false;
  return verifyBytes(signingPayload(will), will.signature.value, will.signature.key);
}

export function checkWill(input: unknown): WillReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!validateSchema(input)) {
    for (const e of validateSchema.errors ?? []) {
      errors.push(`${e.instancePath || "(root)"} ${e.message ?? "is invalid"}`.trim());
    }
    return { valid: false, errors, warnings, signed: false, signatureValid: null };
  }
  const will = input as unknown as Will;

  if (will.threshold > will.guardians.length) {
    errors.push(`/threshold ${will.threshold} is more than the ${will.guardians.length} guardians`);
  }
  const ids = will.guardians.map((g) => g.id);
  if (new Set(ids).size !== ids.length) errors.push("/guardians ids must be unique");
  const recipients = will.guardians.map((g) => g.recipient);
  if (new Set(recipients).size !== recipients.length) errors.push("/guardians each guardian needs their own key");

  if (will.commitments.recovery_mode && !will.maker.recovery_recipient) {
    errors.push("/maker/recovery_recipient is required when commitments.recovery_mode is true");
  }
  if (will.maker.recovery_recipient && recipients.includes(will.maker.recovery_recipient)) {
    errors.push("/maker/recovery_recipient must not be a guardian's key");
  }
  if (will.threshold === will.guardians.length) {
    warnings.push("threshold equals the number of guardians: one lost guardian blocks release");
  }
  if (will.escrow.length < 2) warnings.push("escrow: use at least 2 providers so one outage can't lose the bundle");
  if (will.guardians.some((g) => !g.recipient.startsWith("age1pq1"))) {
    warnings.push("guardians: prefer post-quantum keys (age1pq1…) for long-term escrow");
  }
  const kinds = new Set(will.guardians.map((g) => g.kind));
  if (kinds.size < 2) warnings.push("guardians: mix kinds (user reps, nonprofits, developers) for independence");

  const signed = Boolean(will.signature);
  const signatureValid = signed ? verifyWillSignature(will) : null;
  if (signed && !signatureValid) errors.push("/signature does not verify (will changed after signing, or wrong key)");
  if (!signed) warnings.push("not signed yet: run `heirware sign`");

  return { valid: errors.length === 0, errors, warnings, signed, signatureValid };
}
