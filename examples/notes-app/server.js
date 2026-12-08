// Example Notes: a tiny app used in Heirware fire drills. No dependencies.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

const notes = JSON.parse(readFileSync(new URL("./data/notes.json", import.meta.url), "utf8"));
const port = Number(process.env.PORT ?? 8080);

createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname === "/health") return res.end("ok");
  const owner = url.searchParams.get("owner");
  const list = owner ? notes.filter((n) => n.owner === owner) : notes;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(list, null, 2));
}).listen(port, () => console.log(`Example Notes on http://localhost:${port}`));
