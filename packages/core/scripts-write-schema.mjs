// Writes spec/will.schema.json from the TypeScript source of truth.
import { writeFileSync } from "node:fs";
import { willSchema } from "./dist/will-schema.js";
const out = new URL("../../spec/will.schema.json", import.meta.url);
writeFileSync(out, JSON.stringify(willSchema, null, 2) + "\n");
console.log("wrote", out.pathname);
