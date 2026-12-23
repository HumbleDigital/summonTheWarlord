# summonTheWarlord — Agent Guide

## Project Summary
- CLI (`summon-cli.js`) buys/sells SPL tokens through SolanaTracker Raptor (`lib/swapClient.js`, native `fetch`) and signs locally with `@solana/kit` (`lib/trades.js`).
- Configuration lives in a JSON file under `~/Library/Application Support/summonTheWarlord/config.json`; sensitive keys are managed via macOS Keychain (`utils/keychain.js`).
- Notifications are macOS-only (`utils/notify.js`); the project is not intended to run on other operating systems.

## Repository Expectations (Codex)
- Keep changes small and targeted unless a refactor is explicitly requested.
- Run `npm test` and `npm run lint` after changes in `lib/`, `utils/`, `scripts/`, `summon-cli.js`, or `test/`.
- Never log or persist private keys or API keys; use the Keychain flows.
- Prefer `rg` for search and `apply_patch` for focused edits.
- If a change affects on-chain trades, call out manual verification steps.

## Environment & Tooling
- Target Node.js ≥24.24.0 with ES modules enabled. Dependencies are already vendored via `npm install`.
- Assumes macOS access to Keychain; avoid running flows that bypass secure storage.
- Swaps: Raptor `GET /quote` → `POST /swap` → local sign → `POST /send-transaction` → poll `GET /transaction/{signature}`. Base URL is `raptorBaseUrl` (default `https://raptor.solanatracker.io`). Spec: `https://docs.solanatracker.io/raptor/http/openapi.json`.
- `rpcUrl` is read-only (balances, mint decimals, doctor) via `lib/rpc.js`; default `https://api.mainnet-beta.solana.com`. Never send swaps through it.

## Configuration & Secrets
- Never commit wallet secrets or API keys. Use the `summon keychain` commands to inspect or update stored keys.
- Default config (`lib/config.js`) seeds public mainnet RPC and migrates the saved 2.x SolanaTracker public RPC default; custom `rpcUrl` values stay untouched.
- `priorityFee` may be `"auto"` or numeric. Percent-based amounts are strings ending with `%`, while `"auto"` consumes the full balance for sells.
- `executionMode`, `jito`, and `DEBUG_MODE` were removed in 3.0.0 and are stripped on load (`DEPRECATED_KEYS`).
- Verbose logs follow `WARLORD_LOG_LEVEL`. When that variable is unset and `NODE_ENV` is `development`, the level is debug.
- Trade amounts become integer base units before quoting (`lib/amounts.js`, BigInt): SOL × 1e9 for buys, token × 10^decimals for sells, percents and sell `"auto"` from the RPC balance.
- `walletSecretKey` must not reappear in config: load/normalize strips deprecated secret keys; do not reintroduce disk storage of private keys.
- Private key paste requires an interactive TTY (`lib/secretInput.js`); non-TTY pipe/paste is refused.
- Validate keys with `lib/privateKey.js` before Keychain store; do not log secret material in errors.

## Security-related modules
- `lib/privateKey.js` — async parse/validate of Base58 or JSON 32/64-byte material via WebCrypto Ed25519; `createSignerFromSecretKey` builds a Kit `KeyPairSigner` and wipes the raw bytes.
- `lib/secretInput.js` — interactive-only secret entry guard.
- `lib/redact.js` — RPC and Raptor URL redaction for operator-facing config display.
- `lib/swapClient.js` — Raptor HTTP client (quote, swap, send-transaction, status); reads text before JSON because some 400/422 errors are plain text.
- `lib/rpc.js` — read-only Kit RPC (SOL/token balances for SPL Token and Token-2022, mint decimals, health).
- `utils/keychain.js` — Keychain store/get/delete via `keytar`.

## Execution & Testing
- Run the CLI via `node summon-cli.js ...` or the `summon` bin. Buying with `"auto"` is disallowed; selling supports `"auto"` and percentage strings.
- Automated tests use **Jest** (`npm test` with `NODE_OPTIONS=--experimental-vm-modules`). Validate critical paths manually: Raptor quote/build and a small live swap on mainnet.
- When debugging trades, log the swap response only if `showQuoteDetails` is true to avoid noisy console output.
- Platform fee (0.4%) is set on Raptor `/quote` (`feeAccount`, `feeBps`; `feeFromInput` true on buys, false on sells) in `lib/swapClient.js`.

## Development Notes
- Prefer lazy-loading trade paths (`lib/trades.js`) where practical for CLI startup.
- Never call Raptor `/send-transaction` with anything but `{ transaction }`; priority fees go on `/swap`.
- Keychain-related failures should surface clear error messages—prefer `Error` objects with actionable guidance instead of generic strings. Do not attach secret-bearing `cause` messages from keytar.

## Operational Checks
- If swaps suddenly fail, test Raptor directly with `curl` (`/health`, `/quote`) and run `summon doctor -v`.
- Public mainnet RPC rate-limits; operators with heavy use should set their own `rpcUrl`.
- Confirm macOS notification permissions during setup (`summon setup`) so users see trade confirmations.
- Global `npm link` points at a directory, not a branch name—verify `readlink "$(npm root -g)/@humbledigital/summon"` after worktree changes.

## Codex Instruction Notes
- This file is repository-level guidance. Add `AGENTS.override.md` in a subdirectory when a team needs specialized rules.
- Keep instructions concise; if this file grows large, split guidance across subdirectories to avoid truncation.

## Review Checklist (Codex)
- No changes that bypass Keychain storage or expose secrets in logs.
- `walletSecretKey` (and other deprecated secret keys) must not reappear in config on disk.
- Swaps go through Raptor only; `rpcUrl` stays read-only.
- Fee changes keep buy (`feeFromInput: true`) and sell (`feeFromInput: false`) consistent.
- Raw secret bytes are wiped after Kit signer creation; nothing holds them for the process lifetime.
- If Raptor or RPC behavior changes, note manual verification steps.
