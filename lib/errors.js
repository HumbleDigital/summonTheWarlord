export class AppError extends Error {
  constructor(message, { cause, details } = {}) {
    super(message);
    this.name = this.constructor.name;
    if (cause) {
      this.cause = cause;
    }
    if (details) {
      this.details = details;
    }
  }
}

export class ConfigError extends AppError {}
export class KeychainError extends AppError {}
export class SwapError extends AppError {}
export class NotificationError extends AppError {}
export class DoctorError extends AppError {}

/**
 * Operator-facing message for Raptor quote/build/send failures.
 * Keeps upstream text and adds an actionable hint for known Raptor faults.
 */
export function formatSwapExecutionError(err) {
  const msg = err?.message || String(err);
  if (/execution plan expired/i.test(msg)) {
    return `${msg} — the quote went stale before the swap was built. Rerun the trade.`;
  }
  if (err?.status === 503 || /HTTP 503/.test(msg)) {
    return (
      `${msg} — SolanaTracker Raptor is temporarily unavailable. Retry shortly; ` +
      `summon doctor checks Raptor health and quotes, not transaction send.`
    );
  }
  if (err?.status === 422 || /HTTP 422/.test(msg)) {
    return `${msg} — Raptor found no route or rejected the request. Check the mint and amount.`;
  }
  return msg;
}

const KNOWN_ON_CHAIN_CUSTOM_ERRORS = {
  6001: "Slippage exceeded (Raptor 6001: MinReturnNotReached). Retry or increase slippage.",
  1: "Insufficient balance for swap or fees.",
};

function extractCustomErrorCode(err) {
  if (err && typeof err === "object") {
    const instr = err.InstructionError;
    if (Array.isArray(instr) && instr[1] && typeof instr[1] === "object" && instr[1].Custom != null) {
      return Number(instr[1].Custom);
    }
  }
  const text = typeof err === "string" ? err : JSON.stringify(err ?? "");
  const decMatch = text.match(/Custom[\s:(]+(\d+)/i) || text.match(/Error Number:\s*(\d+)/i);
  if (decMatch) return Number(decMatch[1]);
  const hexMatch = text.match(/custom program error:\s*0x([0-9a-f]+)/i);
  if (hexMatch) return Number.parseInt(hexMatch[1], 16);
  return null;
}

/**
 * Operator-facing message for confirmed-but-failed on-chain transactions.
 * Decodes known Raptor / Solana program errors without dumping raw JSON.
 */
export function formatOnChainError(err, fallback = "Transaction failed on-chain. Check the explorer.") {
  if (err == null) return fallback;

  const customCode = extractCustomErrorCode(err);
  if (customCode !== null && !Number.isNaN(customCode)) {
    if (KNOWN_ON_CHAIN_CUSTOM_ERRORS[customCode]) {
      return KNOWN_ON_CHAIN_CUSTOM_ERRORS[customCode];
    }
    return `Transaction failed on-chain (program error ${customCode}). Check the explorer.`;
  }

  const text = typeof err === "string" ? err.trim() : "";
  if (/MinReturnNotReached|Slippage/i.test(text)) {
    return KNOWN_ON_CHAIN_CUSTOM_ERRORS[6001];
  }
  if (/InsufficientFunds/i.test(text)) {
    return KNOWN_ON_CHAIN_CUSTOM_ERRORS[1];
  }
  if (/AccountNotFound|InvalidAccountData/i.test(text)) {
    return "Transaction failed on-chain (account not found or invalid account state). Check the explorer.";
  }

  if (text && !/^(failed|InstructionError)$/i.test(text) && !/[{}]/.test(text)) {
    const clean = text.replace(/\s+/g, " ").slice(0, 140);
    return `Transaction failed on-chain: ${clean}. Check the explorer.`;
  }

  return fallback;
}
