import {
  SOLANA_ERROR__INSTRUCTION_ERROR__CUSTOM,
  SOLANA_ERROR__INSTRUCTION_ERROR__UNKNOWN,
  SOLANA_ERROR__TRANSACTION_ERROR__UNKNOWN,
  getSolanaErrorFromTransactionError,
  isSolanaError,
} from "@solana/kit";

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
 * Operator-facing message for Raptor quote/build/send failures and Kit errors.
 * Keeps upstream text and adds an actionable hint for known Raptor faults.
 */
export function formatSwapExecutionError(err) {
  if (isSolanaError(err)) {
    const causeMsg = isSolanaError(err.cause) ? ` (${err.cause.message})` : "";
    return `${err.message}${causeMsg}`;
  }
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

/**
 * Convert an RPC transaction error object, JSON string, or Rust Debug string
 * (e.g. "InstructionError(1, Custom(6001))") into the input shape expected by
 * @solana/kit's getSolanaErrorFromTransactionError().
 */
function toKitTransactionErrorInput(err) {
  if (err == null) return null;
  if (typeof err === "object") return err;
  const text = String(err).trim();
  if (!text || /^(failed|InstructionError)$/i.test(text)) return null;

  if (text.startsWith("{")) {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  // Rust Debug format from Raptor: "InstructionError(1, Custom(6001))" or "InstructionError(2, InsufficientFunds)"
  const rustCustom = text.match(/^InstructionError\((\d+),\s*Custom\((\d+)\)\)$/);
  if (rustCustom) {
    return { InstructionError: [Number(rustCustom[1]), { Custom: Number(rustCustom[2]) }] };
  }
  const rustNamed = text.match(/^InstructionError\((\d+),\s*([A-Za-z]+)\)$/);
  if (rustNamed) {
    return { InstructionError: [Number(rustNamed[1]), rustNamed[2]] };
  }

  // Bare transaction error variant name (e.g. "AccountNotFound", "BlockhashNotFound")
  if (/^[A-Z][A-Za-z0-9]+$/.test(text)) {
    return text;
  }

  return null;
}

/**
 * Decode an on-chain transaction failure using @solana/kit's native
 * getSolanaErrorFromTransactionError() and isSolanaError() helpers.
 */
export function formatOnChainError(err, fallback = "Transaction failed on-chain. Check the explorer.") {
  if (err == null) return fallback;

  const solanaErr = isSolanaError(err)
    ? err
    : (() => {
        const kitInput = toKitTransactionErrorInput(err);
        if (!kitInput) return null;
        try {
          return getSolanaErrorFromTransactionError(kitInput);
        } catch {
          return null;
        }
      })();

  if (solanaErr) {
    if (isSolanaError(solanaErr, SOLANA_ERROR__INSTRUCTION_ERROR__CUSTOM)) {
      if (solanaErr.context?.code === 6001) {
        return `Slippage exceeded — Raptor MinReturnNotReached (${solanaErr.message}). Retry or increase slippage.`;
      }
      return `${solanaErr.message}. Check the explorer.`;
    }
    if (
      !isSolanaError(solanaErr, SOLANA_ERROR__TRANSACTION_ERROR__UNKNOWN) &&
      !isSolanaError(solanaErr, SOLANA_ERROR__INSTRUCTION_ERROR__UNKNOWN)
    ) {
      return `${solanaErr.message}. Check the explorer.`;
    }
  }

  const text = typeof err === "string" ? err.trim() : "";
  if (/MinReturnNotReached/i.test(text)) {
    return "Slippage exceeded — Raptor MinReturnNotReached (#6001). Retry or increase slippage.";
  }
  if (text && !/^(failed|InstructionError)$/i.test(text) && !/[{}]/.test(text)) {
    return `Transaction failed on-chain: ${text.replace(/\s+/g, " ").slice(0, 140)}. Check the explorer.`;
  }

  return fallback;
}
