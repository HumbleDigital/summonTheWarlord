import { SwapError } from "./errors.js";

export const AFFILIATE_FEE_ACCOUNT = "8aBKXBErcp1Bi5LmaeGnaXCj9ot7PE4T2wuqHQfeT5E6";
export const AFFILIATE_FEE_BPS = 5; // 0.05%
const REQUEST_TIMEOUT_MS = 20_000;

export class RaptorError extends SwapError {
  constructor(message, { status = null, code = null, cause } = {}) {
    super(message, { cause, details: { status, code } });
    this.status = status;
  }
}

function buildUrl(baseUrl, path, query) {
  const url = new URL(`${String(baseUrl).replace(/\/+$/, "")}${path}`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) {
      url.searchParams.set(key, String(value));
    }
  }
  return url;
}

/**
 * Raptor returns JSON `{ error, code }` for most failures but plain text for some
 * 400/422 parse errors, so always read text first.
 */
async function raptorRequest(baseUrl, path, { method = "GET", query, body, allowStatuses = [] } = {}) {
  const url = buildUrl(baseUrl, path, query);
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    throw new RaptorError(`Raptor ${path} request failed: ${err?.message || err}`, { cause: err });
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok && !allowStatuses.includes(res.status)) {
    const reason = (data && typeof data === "object" && data.error) || text.trim() || res.statusText;
    throw new RaptorError(`Raptor ${path} failed (HTTP ${res.status}): ${reason}`, {
      status: res.status,
      code: data?.code ?? null,
    });
  }
  return { status: res.status, data, text };
}

export function toSlippageBps(slippage) {
  if (typeof slippage === "string" && slippage.trim().toLowerCase() === "auto") {
    return "dynamic";
  }
  return String(Math.round(Number(slippage) * 100));
}

/** config priorityFee: "auto" uses the level; a number is total SOL, sent as lamports. */
export function toRaptorPriorityFee(priorityFee, priorityFeeLevel) {
  if (priorityFee === "auto" || priorityFee === undefined || priorityFee === null) {
    return priorityFeeLevel || "medium";
  }
  return String(Math.round(Number(priorityFee) * 1e9));
}

export async function checkRaptorHealth(baseUrl) {
  const { text } = await raptorRequest(baseUrl, "/health");
  return text.trim();
}

/**
 * GET /quote. `amount` is an integer string in the input mint's smallest unit.
 * The 0.05% affiliate fee is set here and carries into /swap via quoteResponse.
 */
export function toRaptorTxVersion(txVersion = "V0") {
  const upper = String(txVersion ?? "V0").trim().toUpperCase();
  if (upper === "LEGACY" || upper === "V1" || upper === "V0") return upper;
  return "V0";
}

export async function getQuote({
  baseUrl,
  inputMint,
  outputMint,
  amount,
  slippage,
  txVersion = "V0",
  userPublicKey,
  feeFromInput,
}) {
  const version = toRaptorTxVersion(txVersion);
  const { data } = await raptorRequest(baseUrl, "/quote", {
    query: {
      inputMint,
      outputMint,
      amount: String(amount),
      slippageBps: toSlippageBps(slippage),
      jitRouting: version === "V0" ? undefined : "false",
      feeAccount: AFFILIATE_FEE_ACCOUNT,
      feeBps: String(AFFILIATE_FEE_BPS),
      feeFromInput: String(Boolean(feeFromInput)),
      userPublicKey,
    },
  });
  if (!data || typeof data !== "object") {
    throw new RaptorError("Raptor /quote returned an empty response.");
  }
  return data;
}

/** POST /swap. Returns an unsigned base64 transaction plus lastValidBlockHeight. */
export async function buildSwap({
  baseUrl,
  userPublicKey,
  quoteResponse,
  priorityFee,
  priorityFeeLevel,
  txVersion = "V0",
}) {
  const { data } = await raptorRequest(baseUrl, "/swap", {
    method: "POST",
    body: {
      userPublicKey,
      quoteResponse,
      priorityFee: toRaptorPriorityFee(priorityFee, priorityFeeLevel),
      txVersion: toRaptorTxVersion(txVersion),
    },
  });
  if (typeof data?.swapTransaction !== "string" || data.swapTransaction.length === 0) {
    throw new RaptorError("Raptor /swap response missing swapTransaction.");
  }
  return data;
}

function isExpiredPlan(err) {
  return err instanceof RaptorError && err.status === 500 && /execution plan expired/i.test(err.message);
}

/** Quote then build; a stale quote ("Execution plan expired") gets one fresh retry. */
export async function quoteAndBuildSwap({ baseUrl, quoteParams, userPublicKey, priorityFee, priorityFeeLevel }) {
  for (let attempt = 1; ; attempt += 1) {
    const quote = await getQuote({ baseUrl, ...quoteParams, userPublicKey });
    try {
      const swap = await buildSwap({
        baseUrl,
        userPublicKey,
        quoteResponse: quote,
        priorityFee,
        priorityFeeLevel,
        txVersion: quoteParams.txVersion,
      });
      return { quote: swap.quoteResponse ?? quote, swap };
    } catch (err) {
      if (attempt >= 2 || !isExpiredPlan(err)) throw err;
    }
  }
}

/** POST /send-transaction with the signed base64 transaction only. */
export async function sendTransaction({ baseUrl, signedTransactionBase64 }) {
  const { data } = await raptorRequest(baseUrl, "/send-transaction", {
    method: "POST",
    body: { transaction: signedTransactionBase64 },
  });
  return {
    signature: data?.signature ?? null,
    signature_base64: data?.signature_base64 ?? null,
    success: data?.success === true,
  };
}

/**
 * GET /transaction/{signature}. 200 → Raptor status
 * (pending | confirmed | failed | expired); 404 → { status: "not_found" }.
 * Other failures (including 503) throw RaptorError so callers can retry.
 */
export async function getTransactionStatus({ baseUrl, signature }) {
  const { status, data } = await raptorRequest(
    baseUrl,
    `/transaction/${encodeURIComponent(signature)}`,
    { allowStatuses: [404] }
  );
  if (status === 404) {
    return { status: "not_found" };
  }
  return data ?? { status: "pending" };
}
