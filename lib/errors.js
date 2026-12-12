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
