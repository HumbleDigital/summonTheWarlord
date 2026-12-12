import { describe, expect, test } from "@jest/globals";

import { formatOnChainError, formatSwapExecutionError } from "../lib/errors.js";

describe("formatSwapExecutionError", () => {
  test("annotates stale Raptor quotes", () => {
    const msg = formatSwapExecutionError(
      new Error("Raptor /swap failed (HTTP 500): Failed to build swap: Execution plan expired")
    );
    expect(msg).toMatch(/Execution plan expired/);
    expect(msg).toMatch(/Rerun the trade/);
  });

  test("annotates Raptor 503s", () => {
    const msg = formatSwapExecutionError(Object.assign(new Error("Raptor /send-transaction failed (HTTP 503): down"), { status: 503 }));
    expect(msg).toMatch(/temporarily unavailable/i);
    expect(msg).toMatch(/doctor checks Raptor/i);
    expect(msg).not.toMatch(/rpcUrl|advancedTx|executionMode/);
  });

  test("annotates Raptor 422 no-route errors", () => {
    expect(formatSwapExecutionError(new Error("Raptor /quote failed (HTTP 422): No route found"))).toMatch(
      /no route/i
    );
  });

  test("passes through unrelated errors", () => {
    expect(formatSwapExecutionError(new Error("insufficient funds"))).toBe("insufficient funds");
  });
});

describe("formatOnChainError", () => {
  test("decodes Raptor 6001 / MinReturnNotReached slippage errors", () => {
    expect(formatOnChainError({ InstructionError: [1, { Custom: 6001 }] })).toMatch(/Slippage exceeded.*6001/);
    expect(formatOnChainError("InstructionError(1, Custom(6001))")).toMatch(/Slippage exceeded.*6001/);
    expect(formatOnChainError("custom program error: 0x1771")).toMatch(/Slippage exceeded.*6001/);
    expect(formatOnChainError("MinReturnNotReached")).toMatch(/Slippage exceeded.*6001/);
  });

  test("decodes insufficient funds and unknown custom program codes without raw JSON", () => {
    expect(formatOnChainError("InsufficientFunds")).toMatch(/Insufficient balance/);
    const unknown = formatOnChainError({ InstructionError: [2, { Custom: 9999 }] });
    expect(unknown).toBe("Transaction failed on-chain (program error 9999). Check the explorer.");
    expect(unknown).not.toMatch(/[{}]/);
  });

  test("falls back cleanly on generic or empty errors", () => {
    expect(formatOnChainError("InstructionError")).toBe("Transaction failed on-chain. Check the explorer.");
    expect(formatOnChainError("failed")).toBe("Transaction failed on-chain. Check the explorer.");
    expect(formatOnChainError(null)).toBe("Transaction failed on-chain. Check the explorer.");
  });
});
