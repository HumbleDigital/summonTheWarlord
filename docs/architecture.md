# Architecture

summonTheWarlord is a plain JavaScript ES module CLI for Node.js 24.24.0 or newer.

1. `summon-cli.js` parses commands. `lib/config.js` loads and validates the config.
2. `lib/trades.js` reads the private key from the macOS Keychain through `utils/keychain.js`, and reads balances and mint decimals through `lib/rpc.js`.
3. `lib/swapClient.js` sends the quote request to Raptor `GET /quote`, then builds the transaction with `POST /swap`.
4. The CLI signs the transaction locally, sends only the signed transaction to Raptor `POST /send-transaction`, and polls `GET /transaction/{signature}` through `lib/confirmTransaction.js`.

Reads of balances and mint decimals use `rpcUrl`. Swaps never use that RPC endpoint. `utils/notify.js` sends macOS notifications.

## Security model

Full threat model, operator recommendations, and release details are in [SECURITY.md](../SECURITY.md).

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
