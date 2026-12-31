// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { loadConfig } from "./config.js";
import { getPrivateKey } from "../utils/keychain.js";
import { notify } from "../utils/notify.js";
import { checkRpcHealth } from "./rpc.js";
import { checkRaptorHealth, getQuote } from "./swapClient.js";

const WRAPPED_SOL_MINT = "So11111111111111111111111111111111111111112";
const JUP_MINT = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const DOCTOR_QUOTE_LAMPORTS = "100000"; // 0.0001 SOL
const RPC_HINT = "Update `rpcUrl` via `summon config wizard`.";
const SWAP_HINT = "Rerun `summon doctor -v` and check `raptorBaseUrl` via `summon config wizard`.";

function makeResult(name, status, message, details, hint) {
  return { name, status, message, details, hint };
}

async function checkConfig() {
  try {
    const cfg = await loadConfig();
    return { cfg, result: makeResult("config", "ok", "Loaded and normalized config.") };
  } catch (err) {
    return {
      cfg: null,
      result: makeResult(
        "config",
        "fail",
        "Failed to load config.",
        err?.message,
        "Run `summon setup` or `summon config wizard`."
      ),
    };
  }
}

async function checkKeychain() {
  try {
    await getPrivateKey();
    return { ok: true, result: makeResult("keychain", "ok", "Private key accessible.") };
  } catch (err) {
    const message = err?.message || "";
    const missing = /not found/i.test(message);
    return {
      ok: false,
      result: makeResult(
        "keychain",
        "fail",
        missing ? "No private key stored." : "Unable to read private key.",
        missing ? undefined : message,
        "Run `summon keychain store`."
      ),
    };
  }
}

async function checkRpc(rpcUrl) {
  if (!rpcUrl) {
    return makeResult("rpc", "fail", "RPC URL not configured.", undefined, RPC_HINT);
  }
  try {
    await checkRpcHealth(rpcUrl);
    return makeResult("rpc", "ok", "RPC reachable (read-only: balances, decimals).");
  } catch (err) {
    return makeResult("rpc", "fail", "RPC health check failed.", err?.message, RPC_HINT);
  }
}

async function checkSwapApi(cfg) {
  if (!cfg) {
    return makeResult("swap", "skip", "Swap check skipped (config unavailable).");
  }
  const baseUrl = cfg.raptorBaseUrl;
  try {
    const health = await checkRaptorHealth(baseUrl);
    if (health.toUpperCase() !== "OK") {
      return makeResult("swap", "fail", "Raptor health check failed.", health, SWAP_HINT);
    }
    // No wallet needed: Raptor quotes without userPublicKey.
    const quote = await getQuote({
      baseUrl,
      inputMint: WRAPPED_SOL_MINT,
      outputMint: JUP_MINT,
      amount: DOCTOR_QUOTE_LAMPORTS,
      slippage: cfg.slippage,
      txVersion: cfg.txVersion,
      feeFromInput: true,
    });
    if (!quote?.amountOut) {
      return makeResult("swap", "fail", "Raptor quote response missing amountOut.", undefined, SWAP_HINT);
    }
    return makeResult(
      "swap",
      "ok",
      "Raptor reachable; quote OK.",
      `0.0001 SOL → ${quote.amountOut} JUP base units via ${baseUrl}`
    );
  } catch (err) {
    return makeResult("swap", "fail", "Raptor check failed.", err?.message, SWAP_HINT);
  }
}

async function checkNotifications(cfg) {
  if (cfg?.notificationsEnabled === false) {
    return makeResult("notifications", "skip", "Notifications disabled in config.");
  }
  if (process.platform !== "darwin") {
    return makeResult("notifications", "skip", "Notifications are macOS-only.");
  }
  try {
    const ok = notify({
      title: "summonTheWarlord",
      subtitle: "Doctor check",
      message: "Notification test from summon doctor.",
      sound: "Ping",
      throwOnError: true,
    });
    if (!ok) {
      return makeResult(
        "notifications",
        "fail",
        "Notification failed.",
        undefined,
        "Enable terminal notifications or disable `notificationsEnabled`."
      );
    }
    return makeResult("notifications", "ok", "Notification sent.");
  } catch (err) {
    return makeResult(
      "notifications",
      "fail",
      "Notification failed.",
      err?.message,
      "Enable terminal notifications or disable `notificationsEnabled`."
    );
  }
}

export async function runDoctor({ verbose = false } = {}) {
  const results = [];
  const { cfg, result: configResult } = await checkConfig();
  results.push(configResult);

  const { result: keychainResult } = await checkKeychain();
  results.push(keychainResult);

  const rpcResult = await checkRpc(cfg?.rpcUrl);
  results.push(rpcResult);

  const swapResult = await checkSwapApi(cfg);
  results.push(swapResult);

  const notifyResult = await checkNotifications(cfg);
  results.push(notifyResult);

  if (verbose) {
    return results.map((item) => ({
      ...item,
      details: item.details || undefined,
      hint: item.hint || undefined,
    }));
  }
  return results;
}
