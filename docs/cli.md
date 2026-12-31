# CLI reference

Run `summon --help` for the command list, or add `--help` to any command. `summon --version` (or `-V`) prints the installed version.

| Command | What it does |
| --- | --- |
| `summon setup` | Runs interactive setup for config and asks whether to store or replace your private key in the macOS Keychain. |
| `summon man` | Shows the built-in manual. Alias: `summon m`. |
| `summon buy [mint] [amount]` | Buys a token with a fixed SOL amount or a percentage such as `25%`. `auto` is not supported for buys. |
| `summon sell [mint] [amount]` | Sells a fixed token amount, a percentage such as `50%`, or `auto` for the full balance. |
| `summon wallet` | Opens your SolanaTracker wallet page in the browser. Alias: `summon w`. |
| `summon doctor [-v]` | Checks config, Keychain access, read-only RPC health, Raptor health with a live quote, and macOS notifications when enabled. `-v` or `--verbose` prints details. |
| `summon config view` | Shows the current config, with RPC and Raptor URL credentials redacted. |
| `summon config edit` | Opens the config in `$EDITOR`, or `vim` if it is unset. |
| `summon config set <key> <value>` | Sets one config value. |
| `summon config wizard` | Interactive config editor with type validation. |
| `summon config list` | Lists config keys and their expected types. |
| `summon keychain store` | Stores your private key in the macOS Keychain. It needs an interactive terminal and validates the key before writing. |
| `summon keychain unlock` | Verifies Keychain retrieval without printing the key. |
| `summon keychain delete` | Deletes the stored private key. |

In an interactive terminal, `buy` and `sell` prompt for a missing mint or amount. The mint is the token's base58 address.

Setup asks for `rpcUrl`, `raptorBaseUrl`, `slippage`, `priorityFee`, `priorityFeeLevel`, `txVersion`, `showQuoteDetails`, `notificationsEnabled`, and whether to store or replace your private key now. See [Configuration](configuration.md).

## Examples

```bash
summon buy <TOKEN_MINT> 0.1
summon buy <TOKEN_MINT> 25%
summon sell <TOKEN_MINT> 50%
summon sell <TOKEN_MINT> auto
```

## Confirmation

After a swap is sent, the CLI polls Raptor for the transaction status for up to 50 seconds. A timeout is reported as UNKNOWN with a SolanaTracker explorer link. It is not reported as failed, because the swap may still have landed.

See [Fees](../README.md#fees) for the platform fee.
