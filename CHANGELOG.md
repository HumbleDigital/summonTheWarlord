# Changelog

All notable changes to summonTheWarlord are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

Pending user-visible changes are recorded as fragments in [`changes/`](changes/README.md) and are added here when a release is prepared.

## [3.1.0] - 2026-12-31

### Added

- Add --version (-V) to print the installed summon version.

### Changed

- Relicense summonTheWarlord from MIT to Apache-2.0 and include the NOTICE file in the npm package.
- Restructure the README and move detailed CLI, configuration, and upgrade documentation into docs/.

## [3.0.4] - 2026-12-23

### Changed

- Switched CI and npm publishing workflows to `ubuntu-latest`.

## [3.0.3] - 2026-12-23

### Changed

- Renamed the npm package from `@vault77/summon` to `@humbledigital/summon`. Existing configuration and Keychain entries are preserved.

## [3.0.2] - 2026-12-12

### Changed

- Updated development dependencies, added Jest dependency overrides, and updated the GitHub Actions workflows.

## [3.0.1] - 2026-12-12

### Changed

- Added SolanaTracker Raptor links to the README.

## [3.0.0] - 2026-12-12

### Added

- `raptorBaseUrl` configuration and `txVersion` support for `V0`, `V1`, and `LEGACY`.

### Changed

- Swaps use SolanaTracker Raptor with no API key, and transactions are signed locally with `@solana/kit`.
- The 0.4% platform fee is taken from the SOL side of both buys and sells.
- `rpcUrl` is read-only and defaults to public Solana mainnet RPC.
- Requires Node.js 24.24.0 or newer.

### Removed

- `solana-swap` and `@solana/web3.js`.
- The `executionMode`, `jito`, and `DEBUG_MODE` configuration keys, which are stripped when the config loads.

## [2.3.1] - 2026-10-22

### Security

- Pinned `axios` to `^1.20.0` and `follow-redirects` to `^1.16.1` through overrides.

Earlier history is available in [GitHub Releases](https://github.com/HumbleDigital/summonTheWarlord/releases) and the [repository tags](https://github.com/HumbleDigital/summonTheWarlord/tags).
