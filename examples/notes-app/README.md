# Example Notes

A tiny app used by `heirware drill` and CI. Each note has an `owner`; in the drill,
each owner gets their own encrypted data package and 24 recovery words.

Run it: `node server.js` or `docker compose up --build`, then open http://localhost:8080.

The `.env` file holds a **fake** secret on purpose: the drill checks that secrets are never bundled.
