# Troubleshooting

Start with:

```bash
summon doctor -v
```

The doctor command checks config, Keychain access, the RPC endpoint, and Raptor. The Raptor quote check needs no wallet. The Keychain check reports a failure until you store a key. If notifications are enabled, doctor also sends a test notification. Disable them with `summon config set notificationsEnabled false` if you want to run doctor without a notification.

## Rate limits on balance lookups

The public Solana mainnet RPC rate-limits requests. Set your own read-only RPC endpoint:

```bash
summon config set rpcUrl https://your-rpc.example
```

A custom `rpcUrl` may contain an API key. Keep config files and debug output that contain it private.

## Keychain access

Run `summon keychain store` in an interactive terminal to store a key, then `summon keychain unlock` to check retrieval. Piped secrets are refused. In Keychain Access, look for the `summonTheWarlord` service and the `wallet-private-key` account.

## Raptor errors

Check `raptorBaseUrl` with `summon config view`. Run with `WARLORD_LOG_LEVEL=debug` for more log output.

## Swap status is UNKNOWN

The CLI stopped waiting for confirmation after 50 seconds. The swap may still have landed. Open the explorer link printed by the CLI before sending another trade.

## Config reset

If the config contains invalid JSON, the CLI backs it up as `config.json.invalid-<timestamp>` and restores defaults. See [Configuration](configuration.md).

## Global binary collision

If npm reports `EEXIST` when installing `@humbledigital/summon`, remove the old package first. See [Upgrading](upgrading.md).
