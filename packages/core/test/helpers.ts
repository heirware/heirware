import { generateEncryptionKeyPair, generateSigningKeyPair, type EncryptionKeyPair, type Will } from "../src/index.js";

export async function makeGuardians(n: number): Promise<Array<{ id: string; keys: EncryptionKeyPair }>> {
  const out = [];
  for (let i = 1; i <= n; i++) out.push({ id: `g${i}`, keys: await generateEncryptionKeyPair() });
  return out;
}

export async function makeWill(): Promise<{ will: Will; signingSecret: string }> {
  const signing = generateSigningKeyPair();
  const recovery = await generateEncryptionKeyPair();
  const guardians = await makeGuardians(5);
  const kinds = ["user_rep", "nonprofit", "library", "developer", "user_rep"] as const;
  const will: Will = {
    heirware: "0.1",
    id: "example-app",
    maker: {
      name: "Example Ltd",
      jurisdiction: "GB",
      company_registry: { registry: "companies_house", number: "00000000" },
      website: "https://example.org",
      contact: "will@example.org",
      signing_key: signing.publicKey,
      recovery_recipient: recovery.recipient,
    },
    apps: [{ id: "web", name: "Example", kind: "web", urls: ["https://app.example.org"] }],
    commitments: {
      export_window_days: 365,
      no_data_sale: true,
      licence_on_release: "Apache-2.0",
      self_host_bundle: true,
      no_kill_switch: true,
      recovery_mode: true,
    },
    dependencies: [{ name: "Stripe", purpose: "payments", substitute: "Any payment provider; set PAYMENTS_* env vars" }],
    guardians: guardians.map((g, i) => ({ id: g.id, name: `Guardian ${i + 1}`, kind: kinds[i]!, recipient: g.keys.recipient })),
    threshold: 3,
    triggers: { heartbeat_days: 30, grace_days: 14, domains: ["example.org"], company_registry: true },
    escrow: [
      { uri: "s3://heirware-escrow-eu/example-app", provider: "cloudflare-r2" },
      { uri: "s3://heirware-mirror-eu/example-app", provider: "backblaze-b2" },
    ],
    created_at: "2026-12-08T00:00:00Z",
  };
  return { will, signingSecret: signing.secretKey };
}
