// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, test } from "@jest/globals";
import {
  SOLANA_ERROR__TRANSACTION_ERROR__BLOCKHASH_NOT_FOUND,
  SolanaError,
} from "@solana/kit";

import { formatOnChainError, formatSwapExecutionError } from "../lib/errors.js";

describe("formatSwapExecutionError", () => {
  test("surfaces native @solana/kit SolanaError messages", () => {
    const err = new SolanaError(SOLANA_ERROR__TRANSACTION_ERROR__BLOCKHASH_NOT_FOUND);
    expect(formatSwapExecutionError(err)).toMatch(/Blockhash not found/i);
  });

  test("annotates stale Raptor quotes", () => {
    const msg = formatSwapExecutionError(
      new Error("Raptor /swap failed (HTTP 500): Failed to build swap: Execution plan expired")
    );
    expect(msg).toMatch(/Execution plan expired/);
    expect(msg).toMatch(/Rerun the trade/);
  });

  test("annotates Raptor 503s", () => {
    const msg = formatSwapExecutionError(
      Object.assign(new Error("Raptor /send-transaction failed (HTTP 503): down"), { status: 503 })
    );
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
  test("decodes Raptor 6001 / MinReturnNotReached via @solana/kit", () => {
    expect(formatOnChainError({ InstructionError: [1, { Custom: 6001 }] })).toMatch(
      /Slippage exceeded.*#6001.*instruction #2/
    );
    expect(formatOnChainError("InstructionError(1, Custom(6001))")).toMatch(
      /Slippage exceeded.*#6001.*instruction #2/
    );
    expect(formatOnChainError("{\"InstructionError\":[1,{\"Custom\":6001}]}")).toMatch(
      /Slippage exceeded.*#6001.*instruction #2/
    );
  });

  test("decodes standard Solana instruction and transaction errors via @solana/kit", () => {
    expect(formatOnChainError({ InstructionError: [2, "InsufficientFunds"] })).toContain("Insufficient funds for instruction (instruction #3)");
    expect(formatOnChainError("InstructionError(2, InsufficientFunds)")).toContain("Insufficient funds for instruction (instruction #3)");
    expect(formatOnChainError("AccountNotFound")).toMatch(/Attempt to debit an account/);
    expect(formatOnChainError("BlockhashNotFound")).toMatch(/Blockhash not found/);
    const custom = formatOnChainError({ InstructionError: [2, { Custom: 9999 }] });
    expect(custom).toBe("Custom program error: #9999 (instruction #3). Check the explorer.");
    expect(custom).not.toMatch(/[{}]/);
  });

  test("falls back cleanly on generic or empty errors", () => {
    expect(formatOnChainError("InstructionError")).toBe("Transaction failed on-chain. Check the explorer.");
    expect(formatOnChainError("failed")).toBe("Transaction failed on-chain. Check the explorer.");
    expect(formatOnChainError(null)).toBe("Transaction failed on-chain. Check the explorer.");
  });
});
