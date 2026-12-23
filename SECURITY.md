# Security Policy

## Supported Versions

Security fixes are released from the latest published version of `@humbledigital/summon`.
Users should upgrade with:

```bash
npm install -g @humbledigital/summon@latest
```

## Threat Model

### At rest

- Wallet private keys are stored in the macOS Keychain via `keytar`, not in
  `config.json` or other project files.
- Non-secret operator settings (RPC URL, Raptor URL, slippage, fees, etc.)
  live in `~/Library/Application Support/summonTheWarlord/config.json`.
- The RPC URL may embed an API key as a query parameter; treat that file as
  sensitive on shared machines and avoid pasting full URLs into public logs.

### In use

- On trade (and related) paths, the key is read from Keychain into the Node
  process heap, parsed, and imported into a non-extractable WebCrypto Ed25519
  `CryptoKey` through `@solana/kit`. The parsed secret bytes are zeroed right
  after the import.
- Keys therefore **do** exist in JavaScript/process memory while the CLI is
  running a swap session (the Keychain string, short-lived parse copies, and the
  `CryptoKey`). They are not claimed to be hardware-enclave-only or
  zero-knowledge to the local process.
- Signing happens locally with that key. The private key never leaves the
  machine; only the signed transaction is sent to Raptor.
- Private key paste requires an interactive terminal; non-TTY pipe/paste is
  refused so secrets are not echoed into logs.

### Same-user malware / local compromise

- Anything that can run as the same macOS user (or with Keychain access and
  process memory access) can potentially read Keychain items the user has
  unlocked, dump process memory, or abuse an already-loaded keypair.
- This tool does not defend against a fully compromised operator account.
  Use OS updates, least privilege, and a dedicated trading wallet.

### Remote swap API trust

- Swap transactions are quoted and built by SolanaTracker Raptor
  (`raptorBaseUrl`, default `https://raptor.solanatracker.io`). The CLI decodes
  the unsigned transaction, refuses to sign unless the wallet is a required
  signer, signs locally, and submits it through Raptor `POST /send-transaction`,
  which forwards it to block leaders.
- Operators must trust that Raptor returns transactions that match the
  intended mint, amounts, and program paths. The CLI does not independently
  re-verify every instruction against a local policy engine, and there is no
  client-side preflight simulation.
- Network path: quote, build, send, and status over HTTPS to Raptor; balances,
  mint decimals, and doctor health checks over the read-only `rpcUrl`.

### Confirmation

After send, the CLI polls Raptor `GET /transaction/{signature}` for up to 50
seconds. `confirmed` counts as confirmed; `failed` and `expired` are reported
as failures. Timeout is **UNKNOWN** with the SolanaTracker explorer link, not
FAILED.

### RPC API keys in URLs

- The default `rpcUrl` is public mainnet and carries no credentials. A custom
  `rpcUrl` may embed an API key; that string appears in config and is sent to
  the RPC host on every read-only request.
- Do not commit config files or share debug dumps that contain full RPC URLs.

## What We Never Do

- Send the private key over the swap HTTP API (only the public key and the
  signed transaction).
- Intentionally log private keys or Keychain secrets.
- Ship or package wallet secrets, API keys, or operator `config.json` in the
  npm tarball.
- Store `walletSecretKey` in config as a supported setting (legacy values are
  stripped; see below).

## Operator Recommendations

- Use a **dedicated trading wallet** with limited balances—not your cold or
  primary holdings wallet.
- Keep Keychain unlocked only as needed; understand that same-user malware can
  target Keychain and process memory.
- Do not share terminal output or CI logs that contain full RPC URLs with API keys.
- Verify token mints and amounts before every live swap.
- Rotate RPC credentials if a URL may have leaked.
- Run `summon keychain store` only in an interactive terminal; the CLI validates
  key format before writing to Keychain and never prints the key on
  `summon keychain unlock`.

## Legacy Config

- `walletSecretKey` and `swapAPIKey` are deprecated keys. `executionMode`,
  `jito` (2.x send options), and `DEBUG_MODE` are deprecated as of 3.0.0.
  `DEBUG_MODE` no longer changes logging. Set `WARLORD_LOG_LEVEL` instead.
- On load and normalize, these keys are **stripped** from the in-memory config
  and rewritten config so secrets are not reintroduced into
  `config.json`.
- Migrate any historical disk secrets into Keychain with
  `summon keychain store`, then confirm with `summon keychain unlock` and
  `summon config view` that the file no longer contains a secret key field.

## Reporting a Vulnerability

Report suspected vulnerabilities privately through GitHub Security Advisories for
this repository, or email `humbledigital+summonthewarlord@mail.grokbot.com`.

Do not open a public issue for vulnerabilities that could expose private keys,
API keys, wallet balances, trade execution behavior, or npm release integrity.

Helpful reports include:

- affected version
- operating system and Node.js version
- exact command or workflow involved
- whether private keys, API keys, or trade execution may be affected
- reproduction steps that avoid exposing real wallet secrets

## Release Integrity

Official npm releases are published from GitHub Actions. The publish workflow:

- installs from `package-lock.json` with `npm ci`
- runs the automated test suite before publishing
- verifies the npm package file allowlist before publishing
- publishes with npm provenance enabled
- uploads an npm SBOM artifact for release review

Release tags use the `vX.Y.Z` format.

## Supply Chain Controls

This repository keeps `package-lock.json` committed and uses `npm ci` in CI and
release workflows. Dependency version updates land through Dependabot against
`develop`, with cooldowns for routine version updates. CI flags pull requests
that introduce new lockfile packages with install scripts.

`.npmrc` pins exact versions (`save-exact=true`) and holds new releases for 7
days (`min-release-age=7`) before `npm install` adopts them.

Production dependency changes that affect key storage, Solana RPC, swap
construction, signing, or HTTP transport require manual review and trade-path
verification before release.
