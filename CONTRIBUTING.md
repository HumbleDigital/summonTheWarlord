# Contributing

Contributions and forks are welcome. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md). Ask questions in [Discussions](https://github.com/HumbleDigital/summonTheWarlord/discussions), and report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## Local setup

Use Node.js 24 as specified in `.nvmrc` (24.24.0 or newer).

```bash
git clone https://github.com/HumbleDigital/summonTheWarlord.git
cd summonTheWarlord
npm ci
node summon-cli.js --help
npm run verify
```

To use the global `summon` command with your checkout, run `npm link`.

## Checks

`npm run verify` is the required local gate. It checks the shared standards, runs ESLint, verifies the npm package file list, runs the Jest tests with coverage, and fails if coverage drops below the committed baseline. You can run individual checks with `npm run lint` and `npm test`.

## Pull requests

- Open small pull requests against `develop`, with one logical change per pull request.
- Link the issue or describe the requirement.
- Run `npm ci && npm run verify`.
- For a user-visible change, add a changelog fragment under `changes/` as described in [changes/README.md](changes/README.md), and update the affected documentation.
- Add these license headers to new and changed source files:

```js
// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC
```

Keep a `#!/usr/bin/env node` line first when a file has one. Do not edit the vendored files in `standards/` by hand.

- Do not commit private keys, API keys, or other secrets. Use your own dedicated wallet for any manual trade verification.

Contributions submitted through pull requests are licensed under Apache-2.0, as described in section 5 of [LICENSE](LICENSE). No CLA or DCO sign-off is required.

See [AGENTS.md](AGENTS.md) for a map of the repository and its invariants.

## Response times

The maintainer aims to acknowledge security reports within 48 hours, triage Discussions and issues within 3 business days, and review pull requests within 5 business days.
