/**
 * JSON Schema for the Heirware Will, spec v0.1.
 * `spec/will.schema.json` is generated from this file (`pnpm --filter @heirware/core run schema`)
 * and a test checks the two never drift apart.
 */
export const WILL_SCHEMA_ID = "https://heirware.org/spec/v0.1/will.schema.json";

export const willSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: WILL_SCHEMA_ID,
  title: "Heirware Will",
  description:
    "A signed, machine-readable promise of what happens to an app's users, data, code and keys if the company behind it dies.",
  type: "object",
  additionalProperties: false,
  required: ["heirware", "id", "maker", "apps", "commitments", "guardians", "threshold", "triggers", "escrow", "created_at"],
  properties: {
    heirware: { const: "0.1", description: "Spec version." },
    id: {
      type: "string",
      pattern: "^[a-z0-9][a-z0-9-]{1,62}$",
      description: "Stable identifier for this will, e.g. 'agencross'.",
    },
    maker: {
      type: "object",
      additionalProperties: false,
      required: ["name", "jurisdiction", "contact", "signing_key"],
      properties: {
        name: { type: "string", minLength: 1, description: "Legal name of the company or person." },
        jurisdiction: { type: "string", pattern: "^[A-Z]{2}$", description: "ISO 3166-1 alpha-2 country code." },
        company_registry: {
          type: "object",
          additionalProperties: false,
          required: ["registry", "number"],
          properties: {
            registry: { enum: ["companies_house", "cac", "other"] },
            number: { type: "string", minLength: 1 },
          },
        },
        website: { type: "string", format: "uri" },
        contact: { type: "string", minLength: 3, description: "Email or URL for will-related contact." },
        signing_key: {
          type: "string",
          pattern: "^ed25519:[A-Za-z0-9_-]{43}$",
          description: "Ed25519 public key that signs this will and heartbeats.",
        },
        recovery_recipient: {
          type: "string",
          pattern: "^age1[0-9a-z]+$",
          description: "Maker's offline recovery public key (recovery mode). The secret half is kept offline.",
        },
      },
    },
    apps: {
      type: "array",
      minItems: 1,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "name", "kind"],
        properties: {
          id: { type: "string", pattern: "^[a-z0-9][a-z0-9-]{0,62}$" },
          name: { type: "string", minLength: 1 },
          kind: { enum: ["web", "api", "mobile", "desktop", "device"] },
          urls: { type: "array", items: { type: "string", format: "uri" } },
          store_ids: {
            type: "object",
            additionalProperties: false,
            properties: { apple: { type: "string" }, google: { type: "string" } },
          },
          local_first: { type: "boolean", description: "Data lives mainly on the user's device." },
        },
      },
    },
    commitments: {
      type: "object",
      additionalProperties: false,
      required: ["export_window_days", "no_data_sale", "licence_on_release", "self_host_bundle", "no_kill_switch"],
      properties: {
        export_window_days: {
          type: "integer",
          minimum: 30,
          description: "Days users can retrieve their data after release.",
        },
        no_data_sale: {
          const: true,
          description: "User data is never sold or transferred as a company asset.",
        },
        licence_on_release: {
          type: "string",
          minLength: 2,
          description: "SPDX licence identifier the code converts to on release, e.g. 'Apache-2.0'.",
        },
        self_host_bundle: { type: "boolean", description: "A runnable bundle is escrowed with each release." },
        no_kill_switch: {
          type: "boolean",
          description: "No licence check or remote switch can disable installed copies.",
        },
        device_keys: { type: "boolean", description: "Device signing keys are released (hardware only)." },
        recovery_mode: { type: "boolean", description: "Bundles are also locked to the maker's offline recovery key." },
      },
    },
    dependencies: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "purpose"],
        properties: {
          name: { type: "string" },
          purpose: { type: "string" },
          substitute: { type: "string", description: "How a successor can replace it." },
        },
      },
    },
    guardians: {
      type: "array",
      minItems: 3,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "name", "kind", "recipient"],
        properties: {
          id: { type: "string", pattern: "^[a-z0-9][a-z0-9-]{0,62}$" },
          name: { type: "string", minLength: 1 },
          kind: { enum: ["user_rep", "nonprofit", "library", "developer", "other"] },
          recipient: { type: "string", pattern: "^age1[0-9a-z]+$", description: "Guardian's age public key." },
          contact: { type: "string" },
        },
      },
    },
    threshold: { type: "integer", minimum: 2, description: "Guardians needed to release." },
    triggers: {
      type: "object",
      additionalProperties: false,
      required: ["heartbeat_days", "grace_days"],
      properties: {
        heartbeat_days: { type: "integer", minimum: 1, maximum: 365 },
        grace_days: { type: "integer", minimum: 7, maximum: 180 },
        domains: { type: "array", items: { type: "string" } },
        company_registry: { type: "boolean", description: "Watch the maker's company registry status." },
        app_store: { type: "boolean", description: "Watch app-store listings." },
      },
    },
    escrow: {
      type: "array",
      minItems: 1,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["uri"],
        properties: {
          uri: { type: "string", pattern: "^(s3|file|https)://" },
          provider: { type: "string" },
        },
      },
    },
    created_at: { type: "string", format: "date-time" },
    updated_at: { type: "string", format: "date-time" },
    signature: {
      type: "object",
      additionalProperties: false,
      required: ["alg", "key", "value"],
      properties: {
        alg: { const: "ed25519" },
        key: { type: "string" },
        value: { type: "string" },
      },
    },
  },
} as const;
