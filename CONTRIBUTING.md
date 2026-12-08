# Contributing to Heirware

Thanks for helping software and data outlive the companies that make them.

## Ways to help

- **Write a will for your app** and tell us what was confusing.
- **Review the spec** in [spec/](spec/): it's a draft (v0.1) and meant to be co-designed with builders and users.
- **Break it**: see [SECURITY.md](SECURITY.md) for how to report problems privately.
- **Code**: issues labelled `good first issue`.

## Development

Requirements: Node.js ≥ 20 and pnpm 9.

```sh
pnpm install
pnpm build
pnpm test
node packages/cli/dist/index.js drill     # full local fire drill
```

Repo layout and roadmap: [docs/ROADMAP.md](docs/ROADMAP.md).

## Ground rules

- No home-made cryptography. Use the audited libraries already in `@heirware/core`.
- Every protocol change updates the spec, the tests, and the threat model together.
- Secrets never go into bundles, logs, tests or fixtures (the drill checks this).
- Licences: code is Apache-2.0; the spec text is CC BY 4.0. By contributing you agree your contribution is licensed the same way.
