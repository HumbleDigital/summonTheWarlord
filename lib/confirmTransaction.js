// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { getTransactionStatus } from "./swapClient.js";

export const CONFIRM_DELAY_SCHEDULE_MS = Object.freeze([
  1000,
  2000,
  4000,
  8000,
  10000,
  12000,
  13000,
]);

export const ON_CHAIN_FAILED_MESSAGE = "Transaction failed on-chain. Check the explorer.";
export const EXPIRED_MESSAGE = "Transaction expired before it landed. Nothing was swapped; rerun the trade.";
export const CONFIRMATION_TIMEOUT_INFO =
  "Confirmation timed out after 50s. Check the explorer — the swap may still have landed.";

const TERMINAL_STATUSES = new Set(["confirmed", "failed", "expired"]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Map a Raptor GET /transaction/{signature} result to confirmed | failed | expired | pending.
 * "pending" and "not_found" (404: not tracked yet) keep polling.
 */
export function classifyRaptorStatus(result) {
  const status = result?.status;
  return TERMINAL_STATUSES.has(status) ? status : "pending";
}

export function extractSignatureFromError(err) {
  const message = String(err?.message ?? err ?? "");
  const match = message.match(/\b([1-9A-HJ-NP-Za-km-z]{87,88})\b/);
  return match ? match[1] : null;
}

export function isTransientSignatureStatusError(err) {
  const status = err?.status ?? err?.statusCode ?? err?.response?.status;
  if (typeof status === "number" && [408, 425, 429, 500, 502, 503, 504].includes(status)) {
    return true;
  }

  const code = String(err?.code ?? "").toUpperCase();
  if (["ECONNRESET", "ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "EAI_AGAIN"].includes(code)) {
    return true;
  }

  const message = String(err?.message ?? err ?? "").toLowerCase();
  return [
    "timeout",
    "timed out",
    "network",
    "fetch failed",
    "socket hang up",
    "temporarily unavailable",
    "too many requests",
    "rate limit",
  ].some((needle) => message.includes(needle));
}

/**
 * Poll Raptor for a transaction sent through /send-transaction.
 * @returns {Promise<{ status: "confirmed" | "failed" | "expired" | "unknown", err: string | null, slot?: number, events?: unknown[] }>}
 */
export async function confirmTransaction({
  signature,
  baseUrl,
  getTransactionStatus: fetchStatus,
  delays = CONFIRM_DELAY_SCHEDULE_MS,
  sleep: sleepFn = sleep,
} = {}) {
  const fetcher = fetchStatus
    ?? (baseUrl ? (sig) => getTransactionStatus({ baseUrl, signature: sig }) : null);
  if (typeof fetcher !== "function") {
    throw new Error("confirmTransaction requires getTransactionStatus or baseUrl.");
  }

  const inspect = async () => {
    try {
      const result = await fetcher(signature);
      const status = classifyRaptorStatus(result);
      return {
        status,
        err: status === "failed" ? (result.error ?? "failed") : status === "expired" ? "expired" : null,
        slot: result?.slot,
        events: result?.events,
      };
    } catch (err) {
      if (!isTransientSignatureStatusError(err)) throw err;
      return { status: "pending", err: null };
    }
  };

  let snapshot = await inspect();
  if (TERMINAL_STATUSES.has(snapshot.status)) {
    return snapshot;
  }

  for (const waitMs of delays) {
    await sleepFn(waitMs);
    snapshot = await inspect();
    if (TERMINAL_STATUSES.has(snapshot.status)) {
      return snapshot;
    }
  }

  return { status: "unknown", err: null };
}
