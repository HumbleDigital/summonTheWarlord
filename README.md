# summonTheWarlord

![Release](https://img.shields.io/npm/v/@vault77/summon?label=release)
![Node](https://img.shields.io/badge/node-%3E%3D24.24.0-brightgreen)
![Platform](https://img.shields.io/badge/platform-macOS-blue)

An open-source, macOS-native Solana swap CLI (`summon`) by Humble Digital, built to be faster and cheaper than web trading platforms. Swaps are quoted, built, and submitted directly through [SolanaTracker Raptor](https://www.solanatracker.io/r/mrmhjjzx) with no API key required, and carry a 0.4% platform fee on the SOL side with no browser overhead.

Your keys stay under your control. Private keys live inside macOS Keychain encryption, load into process memory only for local `@solana/kit` signing, and have raw bytes wiped after import. No accounts, no logins, and no web tracking, with your choice of public mainnet RPC or a custom `rpcUrl`. The full source is open: go ahead, have your AI agent scan it. Includes an interactive setup wizard, `summon doctor` diagnostics, and optional macOS notifications.

---

> **Risk notice:** `summon` executes live, irreversible on-chain Solana swaps. Always verify token mint addresses, amounts, and configuration settings before running a trade.

## Requirements

- Node.js >= 24.24.0 (Node 24 LTS with the December 2026 security releases)
- macOS (required for native Keychain security and system notifications; other operating systems are not supported)

---

## Before `summon setup`

First-time operator? Run `summon man` first for the built-in walkthrough.

Have these inputs ready:

- Nothing else to sign up for: swaps go through [SolanaTracker Raptor](https://www.solanatracker.io/r/mrmhjjzx) (free, no API key) and read-only lookups use public Solana mainnet RPC by default. Bring your own `rpcUrl` only if you want to.
- Wallet private key in an accepted format:
  - Base58 **64-byte** secret key, or Base58 **32-byte** seed
  - JSON byte array of **64** or **32** numbers (example: `[12,34,...]`)
  - Paste only in an **interactive terminal** (piping secrets is refused)

During `summon setup`, you'll be asked for:

- `rpcUrl` (read-only RPC for balances and doctor; default `https://api.mainnet-beta.solana.com`)
- `raptorBaseUrl` (default `https://raptor.solanatracker.io`)
- `slippage` (`number` or `"auto"`)
- `priorityFee` (`number` or `"auto"`)
- `priorityFeeLevel` (`min|low|medium|high|veryHigh`)
- `txVersion` (`V0`, `V1`, or `LEGACY`)
- `showQuoteDetails` (`true`/`false`)
- `notificationsEnabled` (`true`/`false`)
- Whether to store/replace your private key now (`y/N`) and, if yes, paste the key

---

## Community & Support

- **VAULT77 Community:** https://x.com/i/communities/1962257350309650488
- **Support Email:** humbledigital+summonthewarlord@mail.grokbot.com

---

# ⚡️ Step‑by‑Step Quickstart Guide

### 1. Install from npm

```bash
npm install -g @vault77/summon
```

### 2. First Run — Initialize Wallet + Permissions

```bash
summon setup
```

If this is your first time, run `summon man` before setup for the full command walkthrough.

This:

- Creates/updates your config (RPC URL, Raptor URL, slippage, priority fees, etc.)
- Stores your private key in the macOS Keychain (loaded into process memory for local signing while the CLI runs)
- Prompts macOS notification permissions (optional)

---

# ⚔️ Trading Examples

### Buy with 0.1 SOL

```bash
summon buy <TOKEN_MINT> 0.1
```

### Sell 50% of holdings

```bash
summon sell <TOKEN_MINT> 50%
```

---

# 📘 Command Reference

For the full first-time walkthrough:

```bash
summon man
```

- `summon setup` — interactive setup for config plus Keychain/private key prompts
- `summon config view` — show current config (RPC URL credentials redacted in display)
- `summon config edit` — edit config in your `$EDITOR`
- `summon config set <key> <value>` — set one config value
- `summon config wizard` — interactive, validated config editor
- `summon config list` — list config keys and expected types
- `summon keychain store` — store private key in macOS Keychain (interactive TTY; key is validated before write)
- `summon keychain unlock` — verify Keychain retrieval **without printing** the key
- `summon keychain delete` — delete stored private key
- `summon buy [TOKEN_MINT] [amount]` — buy with a fixed SOL amount or percentage (like `25%`); `auto` is not supported for buys
- `summon sell [TOKEN_MINT] [amount]` — sell fixed amount, percent (like `50%`), or `auto`
- `summon wallet` (`summon w`) — open your wallet page in browser
- `summon doctor` (`summon doctor -v`) — run config/Keychain/RPC/swap/notification diagnostics with optional verbose details
- `summon man` — display the built-in manual

---

# 🧰 Local Development (optional)

```bash
git clone https://github.com/HumbleDigital/summonTheWarlord.git
cd summonTheWarlord
npm install
node summon-cli.js setup
```

To run a global `summon` against this checkout:

```bash
npm link
# confirm:
readlink "$(npm root -g)/@vault77/summon"
```

---

# 🛠 Upgrading

```bash
npm install -g @vault77/summon@latest
```

### Notes for 3.0.0

- Requires Node.js >= 24.24.0.
- Swaps are quoted, built, and sent by [SolanaTracker Raptor](https://www.solanatracker.io/r/mrmhjjzx) and signed locally with `@solana/kit`. `solana-swap` and `@solana/web3.js` are gone.
- `rpcUrl` is now read-only (balances, mint decimals, doctor) and defaults to public mainnet. A saved 2.x default (`https://rpc.solanatracker.io/public...`) migrates automatically; custom URLs are kept.
- `executionMode` and `jito` are removed and stripped from `config.json` on load. Raptor's `/send-transaction` takes only the signed transaction and resends to block leaders itself.
- New key: `raptorBaseUrl` (https only).
- The 0.4% platform fee is now taken from the SOL side of each swap: from the SOL you spend on buys, from the SOL you receive on sells. 2.x added it on top of buys.
- `DEBUG_MODE` is removed and stripped from `config.json` on load. Set `WARLORD_LOG_LEVEL` for verbose logs.
- A percent buy leaves the signature fee, the wallet rent-exempt minimum, and rent for a new token account. The completion notice shows the SOL that was quoted.

### Notes for 2.3.x

- Legacy `walletSecretKey` / `swapAPIKey` fields in `config.json` are stripped on load.
- Private key paste requires an interactive terminal.

---

# 👁‍🗨 For Coding Agents & Contributors

See **AGENTS.md** for building conventions, coding rules, and automation guidance.

---

# 🛡 Support

- **Support Email:** humbledigital+summonthewarlord@mail.grokbot.com
- **VAULT77 Community:** https://x.com/i/communities/1962257350309650488

---

# ⚙️ Configuration

The CLI stores configuration in:

- `~/Library/Application Support/summonTheWarlord/config.json`

You can manage it with:

```bash
summon config view
summon config edit
summon config set <key> <value>
summon config wizard
summon config list
```

Tip: use `summon config wizard` for validated prompts and selector-based choices.

Key options:

- `rpcUrl` — read-only Solana RPC for balances, mint decimals, and `summon doctor` (default `https://api.mainnet-beta.solana.com`). Swaps never go through it.
- `raptorBaseUrl` — SolanaTracker Raptor swap API (default `https://raptor.solanatracker.io`, https only)
- `slippage` (number or `"auto"`)
- `priorityFee` (number or `"auto"`)
- `priorityFeeLevel` (`min|low|medium|high|veryHigh`) — required when `priorityFee="auto"`
- `txVersion` (`V0`, `V1`, or `LEGACY`)
- `showQuoteDetails` (`true`/`false`)
- `notificationsEnabled` (`true`/`false`)

After send, the CLI polls Raptor for the transaction status for up to 50s. Timeout is **UNKNOWN** with a SolanaTracker explorer link, not FAILED.

If you want fewer popups, set `notificationsEnabled` to `false`.

Override config location (useful for CI or tests):

- `SUMMON_CONFIG_HOME=/custom/config/dir`
- `SUMMON_CONFIG_PATH=/custom/path/config.json`

Private keys are **not** stored in config. They rest in the macOS Keychain and are loaded into process memory for local signing:

```bash
summon keychain store
summon keychain unlock
summon keychain delete
```

---

# 🔐 Security

Private keys rest in the macOS Keychain and are loaded into process memory for local signing while the CLI runs. The raw key bytes are wiped once the signing key is imported into WebCrypto.

Full threat model, SolanaTracker trust notes, operator recommendations, legacy config cleanup, and vulnerability reporting: see **[SECURITY.md](./SECURITY.md)** (also published in the npm package).

---

# 🧪 Testing & Linting

```bash
npm test
npm run lint
```

---

# 🩺 Diagnostics

```bash
summon doctor
```

Runs checks for config, Keychain access, read-only RPC health, Raptor health plus a live quote (no wallet needed), and macOS notifications (skipped when disabled).

---

# 🫡 Thanks & Open Source

Special thanks to [SolanaTracker](https://www.solanatracker.io/r/mrmhjjzx) for powering swaps through Raptor and making fast, no-API-key Solana execution possible.

This never would have been possible without Open Source Software and these contributions.

Dependencies:

- `@solana/kit` — [MIT](https://github.com/anza-xyz/kit/blob/HEAD/LICENSE)
- `bs58` — [MIT](https://github.com/cryptocoinjs/bs58/blob/HEAD/LICENSE)
- `commander` — [MIT](https://github.com/tj/commander.js/blob/HEAD/LICENSE)
- `fs-extra` — [MIT](https://github.com/jprichardson/node-fs-extra/blob/HEAD/LICENSE)
- `keytar` — [MIT](https://github.com/atom/node-keytar/blob/HEAD/LICENSE)
- `open` — [MIT](https://github.com/sindresorhus/open/blob/HEAD/LICENSE)

Tooling:

- `eslint` — [MIT](https://github.com/eslint/eslint/blob/HEAD/LICENSE)
- `jest` — [MIT](https://github.com/jestjs/jest/blob/HEAD/LICENSE)
