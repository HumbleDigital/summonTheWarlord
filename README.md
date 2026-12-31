# summonTheWarlord

A macOS-native Solana swap CLI. Quote, sign, and send a swap from your terminal, with your private key kept in the macOS Keychain and signing done locally.

Swaps are quoted, built, and sent through [SolanaTracker Raptor](https://www.solanatracker.io/r/mrmhjjzx), which needs no API key. A 0.4% platform fee is taken from the SOL side of each swap. The source is open under the Apache-2.0 license, so read it, or have your AI agent read it, before you put a key near it.

- No accounts, no logins, and no web tracking.
- Your key is stored in the macOS Keychain, and signing happens locally through @solana/kit. Only the signed transaction leaves your machine.
- Reads use public Solana mainnet RPC by default, or your own `rpcUrl`.
- An interactive setup wizard, `summon doctor` diagnostics, and optional macOS notifications.

> **Risk notice:** `summon` executes live, irreversible on-chain Solana swaps. Verify token mint addresses, amounts, and configuration settings before every trade. Use a dedicated trading wallet with a limited balance.

## Requirements

- macOS. The CLI relies on the native Keychain and system notifications, and other operating systems are not supported.
- Node.js 24.24.0 or newer (Node 24 LTS with the December 2026 security releases).

## Quickstart

Install from npm:

```bash
npm install -g @humbledigital/summon
```

Read the built-in walkthrough, then run setup:

```bash
summon man
summon setup
```

Setup creates or updates your config, stores your private key in the macOS Keychain, and optionally asks for macOS notification permission. Nothing else needs a sign-up. Bring your own `rpcUrl` only if you want one.

Have a wallet private key ready in one of these formats:

- Base58 64-byte secret key, or Base58 32-byte seed
- JSON byte array of 64 or 32 numbers

Paste it only in an interactive terminal. Piped secrets are refused.

Setup asks for: `rpcUrl`, `raptorBaseUrl`, `slippage`, `priorityFee`, `priorityFeeLevel`, `txVersion`, `showQuoteDetails`, `notificationsEnabled`, and whether to store or replace your private key now.

## Trade

Buy with 0.1 SOL:

```bash
summon buy <TOKEN_MINT> 0.1
```

Sell 50% of your holdings:

```bash
summon sell <TOKEN_MINT> 50%
```

After a swap is sent, the CLI polls Raptor for the transaction status for up to 50 seconds. A timeout is reported as UNKNOWN with a SolanaTracker explorer link. It is not reported as failed.

## Commands

- `summon setup` runs interactive setup for config plus Keychain and private key prompts.
- `summon man` shows the built-in manual.
- `summon buy [TOKEN_MINT] [amount]` buys with a fixed SOL amount or a percentage such as `25%`. `auto` is not supported for buys.
- `summon sell [TOKEN_MINT] [amount]` sells a fixed amount, a percentage such as `50%`, or `auto`.
- `summon wallet` (alias `summon w`) opens your wallet page in the browser.
- `summon doctor` (add `-v` for verbose output) checks config, Keychain access, read-only RPC health, Raptor health with a live quote (the quote check needs no wallet, though the Keychain check reports a failure until you store a key), and macOS notifications when enabled.
- `summon config view` shows the current config, with RPC URL credentials redacted in the display.
- `summon config edit` opens the config in your `$EDITOR`.
- `summon config set <key> <value>` sets one config value.
- `summon config wizard` is an interactive, validated config editor.
- `summon config list` lists config keys and their expected types.
- `summon keychain store` stores your private key in the macOS Keychain. It needs an interactive terminal and validates the key before writing.
- `summon keychain unlock` verifies Keychain retrieval without printing the key.
- `summon keychain delete` deletes the stored private key.

## Fees

The 0.4% platform fee comes out of the SOL side of each swap. On a buy, it comes from the SOL you spend. On a sell, it comes from the SOL you receive. Version 2.x added the fee on top of buys, and 3.0.0 moved it to the SOL side.

A percentage buy leaves enough SOL for the signature fee, the wallet's rent-exempt minimum, and rent for a new token account. The completion notice shows the SOL that was quoted.

## Security

Full threat model, operator recommendations, and release details are in [SECURITY.md](./SECURITY.md).

What the design guarantees:

- Private keys rest in the macOS Keychain through `keytar`. They are not stored in `config.json` or any project file.
- On a trade, the key is read from the Keychain into the Node process, imported into a non-extractable WebCrypto Ed25519 key through @solana/kit, and the parsed secret bytes are zeroed right after import.
- Signing happens locally. The private key is never sent to the swap API. Only the public key and the signed transaction are.
- The CLI decodes the unsigned transaction Raptor returns and refuses to sign unless your wallet is a required signer.
- Private key paste requires an interactive terminal, so secrets are not echoed into logs.

What it does not claim:

- Keys exist in process memory while a swap session runs. The tool is not hardware-enclave-only.
- Anything that can run as your macOS user, or reach your unlocked Keychain and process memory, can potentially read the key. Use a dedicated trading wallet.
- You trust Raptor to return a transaction that matches the mint, amounts, and program paths you asked for. The CLI does not re-check every instruction against a local policy engine, and it does not run a client-side preflight simulation.
- A custom `rpcUrl` may embed an API key, and it is sent to the RPC host on every read request. Keep config files and debug output that contain it out of public places.

Releases are published to npm from GitHub Actions with npm provenance, installed from `package-lock.json` with `npm ci`, and tested before publishing. Report a vulnerability privately through GitHub Security Advisories on this repository, or by email to humbledigital+github@mail.grokbot.com. Please do not open a public issue for anything that could expose keys, balances, or trade execution.

## Configuration

The config lives at `~/Library/Application Support/summonTheWarlord/config.json`. Manage it with the `summon config` commands above. `summon config wizard` gives validated prompts and selectors.

Key options:

- `rpcUrl`: read-only Solana RPC for balances, mint decimals, and `summon doctor`. Default `https://api.mainnet-beta.solana.com`. Swaps never go through it.
- `raptorBaseUrl`: the SolanaTracker Raptor swap API. Default `https://raptor.solanatracker.io`, https only.
- `slippage`: a number or `"auto"`.
- `priorityFee`: a number or `"auto"`.
- `priorityFeeLevel`: `min`, `low`, `medium`, `high`, or `veryHigh`. Required when `priorityFee` is `"auto"`.
- `txVersion`: `V0`, `V1`, or `LEGACY`.
- `showQuoteDetails`: `true` or `false`.
- `notificationsEnabled`: `true` or `false`. Set it to `false` for fewer popups.

Override the config location, for CI or tests, with `SUMMON_CONFIG_HOME=/custom/config/dir` or `SUMMON_CONFIG_PATH=/custom/path/config.json`. Set `WARLORD_LOG_LEVEL` for verbose logs.

## Upgrading

```bash
npm install -g @humbledigital/summon@latest
```

### Migrating from `@vault77/summon`

Uninstall the old package first so the global `summon` binary does not collide (`EEXIST`), then install `@humbledigital/summon`:

```bash
npm uninstall -g @vault77/summon && npm install -g @humbledigital/summon
```

Your existing `~/Library/Application Support/summonTheWarlord/config.json` and macOS Keychain entry are preserved automatically. You do not need to re-run `summon setup`.

Notes for 3.0.0:

- Requires Node.js 24.24.0 or newer.
- Swaps are quoted, built, and sent by SolanaTracker Raptor and signed locally with @solana/kit. `solana-swap` and `@solana/web3.js` are gone.
- `rpcUrl` is read-only and defaults to public mainnet. A saved 2.x default migrates automatically, and custom URLs are kept.
- `executionMode` and `jito` are removed and stripped from `config.json` on load. Raptor's `/send-transaction` takes only the signed transaction and resends to block leaders itself.
- New key: `raptorBaseUrl` (https only).
- `DEBUG_MODE` is removed and stripped on load. Set `WARLORD_LOG_LEVEL` instead.

Notes for 2.3.x:

- Legacy `walletSecretKey` and `swapAPIKey` fields in `config.json` are stripped on load.
- Private key paste requires an interactive terminal.

## Development

```bash
git clone https://github.com/HumbleDigital/summonTheWarlord.git
cd summonTheWarlord
npm install
node summon-cli.js setup
```

To run a global `summon` against your checkout, run `npm link`. Run the tests and linter with `npm test` and `npm run lint`. Contributors and coding agents should read [AGENTS.md](./AGENTS.md) for conventions.

## Contact

Questions, bugs, and support: humbledigital+github@mail.grokbot.com

## License

Apache-2.0. Copyright Humble Digital LLC. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

## Credits

Swaps run through [SolanaTracker Raptor](https://www.solanatracker.io/r/mrmhjjzx). The CLI is built on open-source packages, all MIT licensed: `@solana/kit`, `bs58`, `commander`, `fs-extra`, `keytar`, and `open`, with `eslint` and `jest` for tooling.
