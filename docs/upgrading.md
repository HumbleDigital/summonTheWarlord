# Upgrading

```bash
npm install -g @humbledigital/summon@latest
```

## Migrating from `@vault77/summon`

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
