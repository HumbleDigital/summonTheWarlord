<p align="left">
  <a href="https://humbledigital.net">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/humbledigital-wordmark-white-transparent.png" />
      <source media="(prefers-color-scheme: light)" srcset="docs/assets/humbledigital-wordmark-dark-transparent.png" />
      <img alt="Humble Digital" src="docs/assets/humbledigital-wordmark-dark-transparent.png" width="220" />
    </picture>
  </a>
</p>

# summonTheWarlord

A macOS Solana swap CLI that trades through SolanaTracker Raptor and signs live transactions locally with a private key stored in the macOS Keychain.

[![CI](https://github.com/HumbleDigital/summonTheWarlord/actions/workflows/ci.yml/badge.svg)](https://github.com/HumbleDigital/summonTheWarlord/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)
[![Node.js >=24](https://img.shields.io/badge/node-%3E%3D24.0.0-brightgreen.svg)](package.json)
[![npm](https://img.shields.io/npm/v/@humbledigital/summon)](https://www.npmjs.com/package/@humbledigital/summon)

```console
$ summon --help
Usage: summon [options] [command]

Summon Solana CLI

Options:
  -V, --version         output the version number
  -h, --help            display help for command

Commands:
  config                Manage CLI configuration
  setup                 Run interactive setup for config and keychain
  keychain              Manage private key storage in macOS Keychain
  buy [mint] [amount]   Buy a token with SOL (prompts for missing values in
                        interactive TTY)
  sell [mint] [amount]  Sell a token for SOL (prompts for missing values in
                        interactive TTY)
  wallet|w              Open your wallet in the browser via SolanaTracker.io
  doctor [options]      Run environment and connectivity checks
  man|m                 Display usage and help information
  help [command]        display help for command
```

## Why it exists

summonTheWarlord is for macOS users who want to quote, sign, and send Solana swaps from the terminal. It buys SPL tokens and Token-2022 tokens with SOL and sells them for SOL. Swaps are quoted, built, and sent through [SolanaTracker Raptor](https://raptor.solanatracker.io), which needs no API key. [Sign up for SolanaTracker](https://www.solanatracker.io/r/mrmhjjzx). This is Scooby Carolan's referral link. You need macOS and Node.js 24.24.0 or newer. The CLI relies on the native Keychain and system notifications, and other operating systems are not supported.

There are no accounts, logins, or web tracking. Your key is stored in the macOS Keychain, and signing happens locally through @solana/kit. Raptor receives your public key and the signed transaction, never your private key. Reads use public Solana mainnet RPC by default, or your own `rpcUrl`. The public RPC rate-limits requests. The source is open under the Apache-2.0 license, so read it, or have your AI agent read it, before you put a key near it. Forks are welcome.

> **Risk notice:** `summon` executes live, irreversible on-chain Solana swaps. Verify token mint addresses, amounts, and configuration settings before every trade. Use a dedicated trading wallet with a limited balance.

Maintained by Humble Digital LLC as an open-source Solana trading tool for macOS.

## Quickstart

Install from npm and read the built-in walkthrough. These commands need no wallet or API key:

```bash
npm install -g @humbledigital/summon
summon man
summon config list
```

Then run setup:

```bash
summon setup
```

Setup creates or updates your config, stores your private key in the macOS Keychain, and sends a test notification if notifications are enabled. Nothing needs a sign-up. Bring your own `rpcUrl` only if you want one.

Have a wallet private key ready as a Base58 64-byte secret key, a Base58 32-byte seed, or a JSON byte array of 64 or 32 numbers. Paste it only in an interactive terminal. Piped secrets are refused.

Buy with 0.1 SOL, or sell 50% of your holdings:

```bash
summon buy <TOKEN_MINT> 0.1
summon sell <TOKEN_MINT> 50%
```

## Features

- Buys tokens with a fixed SOL amount or a percentage of your SOL, and sells a fixed token amount, a percentage, or the full balance.
- Stores the private key in the macOS Keychain and signs transactions locally through @solana/kit.
- Supports SPL Token and Token-2022, with fixed or automatic slippage and priority fees.
- Checks Keychain access, RPC health, and Raptor connectivity with `summon doctor`.
- Polls for confirmation and reports unresolved swaps as UNKNOWN with an explorer link.
- Sends optional macOS notifications for trade and setup events.

## Fees

summonTheWarlord takes an openly disclosed 0.4% (40 bps) platform fee from the SOL side of each swap, paid in native SOL to `8aBKXBErcp1Bi5LmaeGnaXCj9ot7PE4T2wuqHQfeT5E6`. On a buy, it comes from the SOL you spend. On a sell, it comes from the SOL you receive. The fee funds maintenance of this free, open-source tool.

The fee is set as `AFFILIATE_FEE_BPS` in `lib/swapClient.js`. Forks are welcome and are free to change it under the Apache-2.0 license.

Version 2.x added the fee on top of buys. Version 3.0.0 moved it to the SOL side.

A percentage buy leaves enough SOL for the signature fee, the wallet's rent-exempt minimum, and rent for a new token account. The completion notice shows the SOL that was quoted.

## Documentation

- [CLI reference](docs/cli.md): commands, options, and swap confirmation.
- [Configuration](docs/configuration.md): config file location, options, and environment variables.
- [Architecture](docs/architecture.md): how quotes, signing, and RPC reads fit together.
- [Troubleshooting](docs/troubleshooting.md): diagnostics, Keychain access, RPC errors, and unknown swap status.
- [Upgrading](docs/upgrading.md): updating the package and migrating from `@vault77/summon`.
- [Changelog](CHANGELOG.md): release history.

The CLI is built on open-source packages, all MIT licensed: `@solana/kit`, `bs58`, `commander`, `fs-extra`, `keytar`, and `open`, with `eslint` and `jest` for tooling.

## Community

- Questions, ideas, and show-and-tell: [summonTheWarlord Discussions](https://github.com/HumbleDigital/summonTheWarlord/discussions)
- Across all Humble Digital tools: [Humble Digital Discussions](https://github.com/orgs/HumbleDigital/discussions)
- Bug reports and scoped feature requests: [GitHub Issues](https://github.com/HumbleDigital/summonTheWarlord/issues)
- General support: humbledigital+github@mail.grokbot.com

Please read the [Code of Conduct](CODE_OF_CONDUCT.md).

## Contributing

Run `npm ci && npm run verify` for local checks. See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, tests, PR expectations, and Apache-2.0 headers.

## Security

See [SECURITY.md](SECURITY.md) for the threat model. Report vulnerabilities privately to `humbledigital+security@mail.grokbot.com` or through GitHub Security Advisories.

## License

Apache-2.0. Copyright Humble Digital LLC. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

---

Maintained by [Humble Digital LLC](https://humbledigital.net).
