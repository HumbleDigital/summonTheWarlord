# Configuration

The config lives at `~/Library/Application Support/summonTheWarlord/config.json`. Change it with `summon config set <key> <value>`, `summon config wizard`, or `summon config edit`.

| Key | Default | Description |
| --- | --- | --- |
| `rpcUrl` | `https://api.mainnet-beta.solana.com` | Read-only Solana RPC for balances, mint decimals, and `summon doctor`. Swaps never go through it. |
| `raptorBaseUrl` | `https://raptor.solanatracker.io` | The SolanaTracker Raptor swap API. HTTPS only. |
| `slippage` | `10` | Maximum slippage percentage, a non-negative number or `"auto"`. |
| `priorityFee` | `"auto"` | Priority fee as a number in SOL, or `"auto"`. |
| `priorityFeeLevel` | `medium` | `min`, `low`, `medium`, `high`, or `veryHigh`. Used when `priorityFee` is `"auto"`. |
| `txVersion` | `V0` | `V0`, `V1`, or `LEGACY`. `V0` supports address lookup tables and JIT routing. |
| `showQuoteDetails` | `false` | Print quote details after swaps. |
| `notificationsEnabled` | `true` | Enable macOS notifications. Set to `false` for fewer popups. |

## Environment variables

- `SUMMON_CONFIG_PATH=/custom/path/config.json` sets the full path to the config file. It takes precedence over the other location settings.
- `SUMMON_CONFIG_HOME=/custom/config/dir` uses `/custom/config/dir/summonTheWarlord/config.json`.
- `WARLORD_LOG_LEVEL` sets the log level: `debug`, `info`, `warn`, or `error`. The default is `info`, or `debug` when `NODE_ENV=development`.
- `WARLORD_LOG_JSON=1` writes logs as JSON.
- `EDITOR` selects the editor for `summon config edit`.

If the config file is missing, loading it writes the defaults. If it contains invalid JSON, the CLI moves it to a `config.json.invalid-<timestamp>` backup and writes the defaults.
