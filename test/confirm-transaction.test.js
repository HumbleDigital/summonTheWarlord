// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { afterEach, beforeEach, describe, expect, jest, test } from "@jest/globals";
import { installFetchMock } from "./helpers/fetch.js";

const {
  classifyRaptorStatus,
  extractSignatureFromError,
  isTransientSignatureStatusError,
  confirmTransaction,
  CONFIRM_DELAY_SCHEDULE_MS,
  ON_CHAIN_FAILED_MESSAGE,
  EXPIRED_MESSAGE,
  CONFIRMATION_TIMEOUT_INFO,
} = await import("../lib/confirmTransaction.js");

const SIG = "2BfkdW9NWGm9chRf4AdNpq5yBHrgScBLrb9P6ym5scfSA8tcECJgBxzDhS7dEd5McFeTPu1zNyvVjR5L1jaA7ijg";
const MINT = "98sMhvDwXj1RQi5c5Mndm3vPe9cBqPrbLaufMXFNMh5g";
const noSleep = jest.fn().mockResolvedValue(undefined);

let originalFetch;
beforeEach(() => {
  originalFetch = global.fetch;
  noSleep.mockClear();
});
afterEach(() => {
  global.fetch = originalFetch;
});

describe("classifyRaptorStatus", () => {
  test("passes through terminal Raptor statuses", () => {
    expect(classifyRaptorStatus({ status: "confirmed" })).toBe("confirmed");
    expect(classifyRaptorStatus({ status: "failed" })).toBe("failed");
    expect(classifyRaptorStatus({ status: "expired" })).toBe("expired");
  });

  test("treats pending, not_found, and junk as pending", () => {
    expect(classifyRaptorStatus({ status: "pending" })).toBe("pending");
    expect(classifyRaptorStatus({ status: "not_found" })).toBe("pending");
    expect(classifyRaptorStatus(null)).toBe("pending");
    expect(classifyRaptorStatus({})).toBe("pending");
  });
});

describe("extractSignatureFromError", () => {
  test("extracts an 87-88 character signature from an error message", () => {
    expect(extractSignatureFromError(new Error(`Transaction ${SIG} failed`))).toBe(SIG);
  });

  test("does not treat a mint address as a signature", () => {
    expect(extractSignatureFromError(new Error(`bad mint ${MINT}`))).toBeNull();
  });

  test("returns null when no signature is present", () => {
    expect(extractSignatureFromError(new Error("boom"))).toBeNull();
  });
});

describe("isTransientSignatureStatusError", () => {
  test("retries HTTP 503 and timeout messages", () => {
    expect(isTransientSignatureStatusError({ status: 503 })).toBe(true);
    expect(isTransientSignatureStatusError(new Error("request timed out"))).toBe(true);
  });

  test("does not treat a programming error as transient", () => {
    expect(isTransientSignatureStatusError(new TypeError("x is not a function"))).toBe(false);
  });
});

describe("confirmTransaction", () => {
  test("returns confirmed on the first status check", async () => {
    const getTransactionStatus = jest.fn().mockResolvedValue({ status: "confirmed", slot: 7 });
    const result = await confirmTransaction({ signature: SIG, getTransactionStatus, sleep: noSleep });
    expect(result).toMatchObject({ status: "confirmed", err: null, slot: 7 });
    expect(getTransactionStatus).toHaveBeenCalledWith(SIG);
    expect(noSleep).not.toHaveBeenCalled();
  });

  test("returns failed with Raptor's error", async () => {
    const getTransactionStatus = jest.fn()
      .mockResolvedValueOnce({ status: "pending" })
      .mockResolvedValueOnce({ status: "failed", error: "InstructionError: slippage" });
    const result = await confirmTransaction({ signature: SIG, getTransactionStatus, sleep: noSleep });
    expect(result).toMatchObject({ status: "failed", err: "InstructionError: slippage" });
  });

  test("returns expired when the transaction did not land in time", async () => {
    const getTransactionStatus = jest.fn().mockResolvedValue({ status: "expired" });
    const result = await confirmTransaction({ signature: SIG, getTransactionStatus, sleep: noSleep });
    expect(result).toMatchObject({ status: "expired", err: "expired" });
  });

  test("keeps polling not_found and returns unknown after the schedule", async () => {
    const getTransactionStatus = jest.fn().mockResolvedValue({ status: "not_found" });
    const result = await confirmTransaction({ signature: SIG, getTransactionStatus, sleep: noSleep });
    expect(result).toEqual({ status: "unknown", err: null });
    expect(getTransactionStatus).toHaveBeenCalledTimes(CONFIRM_DELAY_SCHEDULE_MS.length + 1);
    expect(noSleep.mock.calls.map(([ms]) => ms)).toEqual([...CONFIRM_DELAY_SCHEDULE_MS]);
  });

  test("treats a thrown status fetch (503) as pending, then confirms", async () => {
    const getTransactionStatus = jest.fn()
      .mockRejectedValueOnce(Object.assign(new Error("HTTP 503"), { status: 503 }))
      .mockResolvedValueOnce({ status: "confirmed" });
    const result = await confirmTransaction({ signature: SIG, getTransactionStatus, sleep: noSleep });
    expect(result.status).toBe("confirmed");
    expect(getTransactionStatus).toHaveBeenCalledTimes(2);
  });

  test("stops polling when status fetch throws a non-transient error", async () => {
    const getTransactionStatus = jest.fn().mockRejectedValue(new TypeError("x is not a function"));
    await expect(
      confirmTransaction({ signature: SIG, getTransactionStatus, sleep: noSleep })
    ).rejects.toThrow(TypeError);
    expect(getTransactionStatus).toHaveBeenCalledTimes(1);
    expect(noSleep).not.toHaveBeenCalled();
  });

  test("polls Raptor GET /transaction/{signature} when given baseUrl", async () => {
    const { calls } = installFetchMock(() => ({ body: { signature: SIG, status: "confirmed", sent_at: 1 } }));
    const result = await confirmTransaction({ signature: SIG, baseUrl: "https://raptor.test", sleep: noSleep });
    expect(result.status).toBe("confirmed");
    expect(calls[0].url.href).toBe(`https://raptor.test/transaction/${SIG}`);
  });

  test("requires a fetcher or baseUrl", async () => {
    await expect(confirmTransaction({ signature: SIG })).rejects.toThrow(/baseUrl/);
  });
});

describe("copy constants", () => {
  test("failed, expired, and timeout copy are short UI sentences without JSON", () => {
    expect(ON_CHAIN_FAILED_MESSAGE).toBe("Transaction failed on-chain. Check the explorer.");
    expect(CONFIRMATION_TIMEOUT_INFO).toBe(
      "Confirmation timed out after 50s. Check the explorer — the swap may still have landed."
    );
    for (const copy of [ON_CHAIN_FAILED_MESSAGE, EXPIRED_MESSAGE, CONFIRMATION_TIMEOUT_INFO]) {
      expect(copy).not.toMatch(/\{/);
    }
  });

  test("delay schedule sums to 50 seconds", () => {
    const total = CONFIRM_DELAY_SCHEDULE_MS.reduce((sum, ms) => sum + ms, 0);
    expect(total).toBe(50000);
  });
});
