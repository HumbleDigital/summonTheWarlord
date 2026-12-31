// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { installFetchMock } from "./helpers/fetch.js";
import * as swapClient from "../lib/swapClient.js";

const {
  RaptorError,
  buildSwap,
  checkRaptorHealth,
  getQuote,
  getTransactionStatus,
  quoteAndBuildSwap,
  sendTransaction,
  toRaptorPriorityFee,
  toSlippageBps,
} = swapClient;

const BASE = "https://raptor.test";
const SOL = "So11111111111111111111111111111111111111112";
const MINT = "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN";
const WALLET = "8aBKXBErcp1Bi5LmaeGnaXCj9ot7PE4T2wuqHQfeT5E6";
const SIG = "2BfkdW9NWGm9chRf4AdNpq5yBHrgScBLrb9P6ym5scfSA8tcECJgBxzDhS7dEd5McFeTPu1zNyvVjR5L1jaA7ijg";

let originalFetch;
beforeEach(() => {
  originalFetch = global.fetch;
});
afterEach(() => {
  global.fetch = originalFetch;
});

describe("param mapping", () => {
  test("slippage auto maps to dynamic, percent maps to bps", () => {
    expect(toSlippageBps("auto")).toBe("dynamic");
    expect(toSlippageBps(10)).toBe("1000");
    expect(toSlippageBps(0.5)).toBe("50");
  });

  test("priorityFee auto uses the level; numeric SOL becomes lamports", () => {
    expect(toRaptorPriorityFee("auto", "high")).toBe("high");
    expect(toRaptorPriorityFee(0.0005, "high")).toBe("500000");
    expect(toRaptorPriorityFee(0, "medium")).toBe("0");
  });

  test("2.x SolanaTracker helpers are gone", () => {
    expect(swapClient.ensureAdvancedTx).toBeUndefined();
    expect(swapClient.getSwapClient).toBeUndefined();
  });
});

describe("getQuote", () => {
  test("sends amount, fee params, and V0 without userPublicKey when omitted", async () => {
    const { calls } = installFetchMock(() => ({ body: { amountOut: "7845" } }));
    const quote = await getQuote({
      baseUrl: `${BASE}/`,
      inputMint: SOL,
      outputMint: MINT,
      amount: "100000",
      slippage: "auto",
      feeFromInput: true,
    });
    expect(quote.amountOut).toBe("7845");
    const { url } = calls[0];
    expect(url.origin + url.pathname).toBe(`${BASE}/quote`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      inputMint: SOL,
      outputMint: MINT,
      amount: "100000",
      slippageBps: "dynamic",
      feeAccount: "8aBKXBErcp1Bi5LmaeGnaXCj9ot7PE4T2wuqHQfeT5E6",
      feeBps: "40",
      feeFromInput: "true",
    });
  });

  test("LEGACY and V1 txVersion disable JIT routing on /quote and sell fees come from output", async () => {
    const { calls } = installFetchMock(() => ({ body: { amountOut: "1" } }));
    await getQuote({
      baseUrl: BASE,
      inputMint: MINT,
      outputMint: SOL,
      amount: "5",
      slippage: 2,
      txVersion: "LEGACY",
      userPublicKey: WALLET,
      feeFromInput: false,
    });
    const params = calls[0].url.searchParams;
    expect(params.has("txVersion")).toBe(false);
    expect(params.get("jitRouting")).toBe("false");
    expect(params.get("slippageBps")).toBe("200");
    expect(params.get("feeFromInput")).toBe("false");
    expect(params.get("userPublicKey")).toBe(WALLET);

    await getQuote({
      baseUrl: BASE,
      inputMint: SOL,
      outputMint: MINT,
      amount: "100",
      slippage: 1,
      txVersion: "V1",
      feeFromInput: true,
    });
    expect(calls[1].url.searchParams.get("jitRouting")).toBe("false");
    expect(calls[1].url.searchParams.has("txVersion")).toBe(false);
  });

  test("plain-text 422 errors surface cleanly", async () => {
    installFetchMock(() => ({ status: 422, body: "Failed to deserialize query string: amount" }));
    const err = await getQuote({ baseUrl: BASE, inputMint: SOL, outputMint: MINT, amount: "x", slippage: 1 })
      .catch((e) => e);
    expect(err).toBeInstanceOf(RaptorError);
    expect(err.status).toBe(422);
    expect(err.message).toBe("Raptor /quote failed (HTTP 422): Failed to deserialize query string: amount");
  });

  test("JSON errors use the error field", async () => {
    installFetchMock(() => ({ status: 400, body: { error: "Invalid output mint", code: 400 } }));
    await expect(
      getQuote({ baseUrl: BASE, inputMint: SOL, outputMint: "bad", amount: "1", slippage: 1 })
    ).rejects.toThrow("Raptor /quote failed (HTTP 400): Invalid output mint");
  });

  test("network failures become RaptorError", async () => {
    global.fetch = async () => {
      throw new TypeError("fetch failed");
    };
    await expect(checkRaptorHealth(BASE)).rejects.toThrow(/Raptor \/health request failed: fetch failed/);
  });
});

describe("buildSwap and quoteAndBuildSwap", () => {
  test("posts userPublicKey, unchanged quoteResponse, and priorityFee", async () => {
    const quote = { amountOut: "1", quoteId: "abc" };
    const { calls } = installFetchMock(() => ({
      body: { swapTransaction: "AQID", lastValidBlockHeight: 1, prioritizationFeeLamports: 9700 },
    }));
    const swap = await buildSwap({
      baseUrl: BASE,
      userPublicKey: WALLET,
      quoteResponse: quote,
      priorityFee: 0.001,
      priorityFeeLevel: "medium",
    });
    expect(swap.swapTransaction).toBe("AQID");
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].body).toEqual({
      userPublicKey: WALLET,
      quoteResponse: quote,
      priorityFee: "1000000",
      txVersion: "V0",
    });
  });

  test("rejects a /swap response without swapTransaction", async () => {
    installFetchMock(() => ({ body: { lastValidBlockHeight: 1 } }));
    await expect(
      buildSwap({ baseUrl: BASE, userPublicKey: WALLET, quoteResponse: {}, priorityFee: "auto" })
    ).rejects.toThrow(/missing swapTransaction/);
  });

  test("re-quotes once when the execution plan expired", async () => {
    let swaps = 0;
    const { calls } = installFetchMock((url) => {
      if (url.pathname === "/quote") return { body: { amountOut: "1", n: calls.length } };
      swaps += 1;
      return swaps === 1
        ? { status: 500, body: { error: "Failed to build swap: Execution plan expired", code: 500 } }
        : { body: { swapTransaction: "AQID" } };
    });
    const { swap } = await quoteAndBuildSwap({
      baseUrl: BASE,
      quoteParams: { inputMint: SOL, outputMint: MINT, amount: "1", slippage: 1, feeFromInput: true },
      userPublicKey: WALLET,
      priorityFee: "auto",
      priorityFeeLevel: "medium",
    });
    expect(swap.swapTransaction).toBe("AQID");
    expect(calls.map((c) => c.url.pathname)).toEqual(["/quote", "/swap", "/quote", "/swap"]);
  });

  test("gives up after the second expired plan and does not retry other 500s", async () => {
    installFetchMock((url) => (url.pathname === "/quote"
      ? { body: { amountOut: "1" } }
      : { status: 500, body: { error: "Failed to build swap: Execution plan expired" } }));
    const args = {
      baseUrl: BASE,
      quoteParams: { inputMint: SOL, outputMint: MINT, amount: "1", slippage: 1 },
      userPublicKey: WALLET,
      priorityFee: "auto",
    };
    await expect(quoteAndBuildSwap(args)).rejects.toThrow(/Execution plan expired/);

    const { calls } = installFetchMock((url) => (url.pathname === "/quote"
      ? { body: { amountOut: "1" } }
      : { status: 500, body: { error: "validation rejected" } }));
    await expect(quoteAndBuildSwap(args)).rejects.toThrow(/validation rejected/);
    expect(calls).toHaveLength(2);
  });
});

describe("sendTransaction", () => {
  test("posts only the signed transaction", async () => {
    const { calls } = installFetchMock(() => ({
      body: { signature: SIG, signature_base64: "c2ln", success: true },
    }));
    const result = await sendTransaction({ baseUrl: BASE, signedTransactionBase64: "AQID" });
    expect(result).toEqual({ signature: SIG, signature_base64: "c2ln", success: true });
    expect(calls[0].url.pathname).toBe("/send-transaction");
    expect(calls[0].body).toEqual({ transaction: "AQID" });
  });

  test("surfaces 400 for bad transactions", async () => {
    installFetchMock(() => ({ status: 400, body: { error: "Invalid signed transaction", code: 400 } }));
    await expect(sendTransaction({ baseUrl: BASE, signedTransactionBase64: "AA" })).rejects.toMatchObject({
      status: 400,
    });
  });
});

describe("getTransactionStatus", () => {
  test("returns Raptor status on 200", async () => {
    installFetchMock(() => ({ body: { signature: SIG, status: "confirmed", sent_at: 1, slot: 9 } }));
    await expect(getTransactionStatus({ baseUrl: BASE, signature: SIG })).resolves.toMatchObject({
      status: "confirmed",
      slot: 9,
    });
  });

  test("maps 404 to not_found", async () => {
    installFetchMock(() => ({ status: 404, body: { error: "Transaction not found.", code: 404 } }));
    await expect(getTransactionStatus({ baseUrl: BASE, signature: SIG })).resolves.toEqual({
      status: "not_found",
    });
  });

  test("throws on 503 so callers can retry", async () => {
    installFetchMock(() => ({ status: 503, body: "Service Unavailable" }));
    await expect(getTransactionStatus({ baseUrl: BASE, signature: SIG })).rejects.toMatchObject({ status: 503 });
  });
});
