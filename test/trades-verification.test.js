// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { beforeEach, describe, expect, jest, test } from "@jest/globals";
import { BASE_CFG, MINT, loadTrades, makeSigner, unsignedSwapTransaction } from "./helpers/trades.js";

const NOTIFY_CFG = { ...BASE_CFG, notificationsEnabled: true };

beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
});

describe("trade verification behavior", () => {
  test("marks verification confirmed and notifies", async () => {
    const { signer } = await makeSigner();
    const { buyToken, mocks } = await loadTrades({ signer });
    const result = await buyToken(MINT, 0.1, { cfg: NOTIFY_CFG, signer });
    expect(result.verificationStatus).toBe("confirmed");
    expect(mocks.notify).toHaveBeenCalledWith(expect.objectContaining({ title: "🟢 Buy Completed" }));
  });

  test("labels base units when mint decimals cannot be loaded", async () => {
    const { signer } = await makeSigner();
    const getMintDecimals = jest.fn().mockRejectedValue(new Error("429"));
    const { buyToken, mocks } = await loadTrades({
      signer,
      getMintDecimals,
      quote: { amountOut: "12500000", priceImpact: 0.5 },
    });
    const result = await buyToken(MINT, 0.1, { cfg: NOTIFY_CFG, signer });
    expect(result.tokensReceivedDecimal).toBeNull();
    expect(result.tokensReceivedDisplay).toBe("12500000 base units");
    const message = mocks.notify.mock.calls[0][0].message;
    expect(message).toContain("12500000 base units");
    expect(message).not.toContain("tokens");
  });

  test("returns unknown when confirmation times out instead of throwing", async () => {
    const { signer } = await makeSigner();
    const { buyToken, mocks } = await loadTrades({ signer, confirmation: { status: "unknown", err: null } });
    const result = await buyToken(MINT, 0.1, { cfg: NOTIFY_CFG, signer });
    expect(result.verificationStatus).toBe("unknown");
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  test("keeps the txid when confirmation throws a non-transient error", async () => {
    const { signer } = await makeSigner();
    const confirmTransaction = jest.fn().mockRejectedValue(new TypeError("x is not a function"));
    const { buyToken, mocks } = await loadTrades({ signer, confirmTransaction });
    const err = await buyToken(MINT, 0.1, { cfg: NOTIFY_CFG, signer }).catch((e) => e);
    expect(err.name).toBe("SwapError");
    expect(err.message).toBe("x is not a function");
    expect(err.details.txid).toEqual(expect.any(String));
    expect(mocks.notify).toHaveBeenCalledWith(expect.objectContaining({ title: "❌ Swap Failed" }));
  });

  test("surfaces a decoded slippage error when confirmation failed on-chain", async () => {
    const { signer } = await makeSigner();
    const { buyToken, mocks } = await loadTrades({
      signer,
      confirmation: { status: "failed", err: "InstructionError(1, Custom(6001))" },
    });
    const err = await buyToken(MINT, 0.1, { cfg: NOTIFY_CFG, signer }).catch((e) => e);
    expect(err.name).toBe("SwapError");
    expect(err.message).toMatch(/Slippage exceeded/);
    expect(err.message).toMatch(/MinReturnNotReached/);
    expect(mocks.notify).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringMatching(/Slippage exceeded/),
    }));
  });

  test("throws a short SwapError with txid when Raptor reports failed", async () => {
    const { signer } = await makeSigner();
    const { buyToken, mocks } = await loadTrades({
      signer,
      confirmation: { status: "failed", err: "InstructionError" },
    });
    const err = await buyToken(MINT, 0.1, { cfg: NOTIFY_CFG, signer }).catch((e) => e);
    expect(err.name).toBe("SwapError");
    expect(err.message).toBe("Transaction failed on-chain. Check the explorer.");
    expect(err.details).toMatchObject({ err: "InstructionError" });
    expect(err.details.txid).toEqual(expect.any(String));
    expect(mocks.notify).toHaveBeenCalledWith(expect.objectContaining({ title: "❌ Swap Failed" }));
  });

  test("throws the expired copy when the transaction expired", async () => {
    const { signer } = await makeSigner();
    const { sellToken } = await loadTrades({ signer, confirmation: { status: "expired", err: "expired" } });
    await expect(sellToken(MINT, "auto", { cfg: BASE_CFG, signer })).rejects.toThrow(/expired before it landed/);
  });

  test("annotates and notifies Raptor build failures without sending", async () => {
    const { signer } = await makeSigner();
    const quoteAndBuildSwap = jest.fn().mockRejectedValue(
      Object.assign(new Error("Raptor /swap failed (HTTP 503): unavailable"), { status: 503 })
    );
    const { buyToken, mocks } = await loadTrades({ signer, quoteAndBuildSwap });
    const err = await buyToken(MINT, 0.1, { cfg: NOTIFY_CFG, signer }).catch((e) => e);
    expect(err.message).toMatch(/^Swap failed: Raptor \/swap failed \(HTTP 503\)/);
    expect(err.message).toMatch(/temporarily unavailable/);
    expect(mocks.sendTransaction).not.toHaveBeenCalled();
    expect(mocks.notify).toHaveBeenCalledWith(expect.objectContaining({ subtitle: "Buy failed" }));
  });

  test("refuses to sign a transaction whose signer is not the wallet", async () => {
    const { signer } = await makeSigner();
    const { signer: stranger } = await makeSigner();
    const quoteAndBuildSwap = jest.fn().mockResolvedValue({
      quote: { amountOut: "1" },
      swap: { swapTransaction: unsignedSwapTransaction(stranger.address) },
    });
    const { buyToken, mocks } = await loadTrades({ signer, quoteAndBuildSwap });
    await expect(buyToken(MINT, 0.1, { cfg: BASE_CFG, signer })).rejects.toThrow(/not a signer/);
    expect(mocks.sendTransaction).not.toHaveBeenCalled();
  });

  test("keeps the local txid when Raptor send fails after signing", async () => {
    const { signer } = await makeSigner();
    const sendTransaction = jest.fn().mockRejectedValue(new Error("Raptor /send-transaction request failed: fetch failed"));
    const { buyToken, mocks } = await loadTrades({ signer, sendTransaction });
    const err = await buyToken(MINT, 0.1, { cfg: BASE_CFG, signer }).catch((e) => e);
    expect(err.message).toMatch(/^Swap failed: Raptor \/send-transaction/);
    expect(err.details.txid).toEqual(expect.any(String));
    expect(mocks.confirmTransaction).not.toHaveBeenCalled();
  });

  test("fails when Raptor does not accept the transaction", async () => {
    const { signer } = await makeSigner();
    const sendTransaction = jest.fn().mockResolvedValue({ signature: null, signature_base64: null, success: false });
    const { buyToken, mocks } = await loadTrades({ signer, sendTransaction });
    await expect(buyToken(MINT, 0.1, { cfg: BASE_CFG, signer })).rejects.toThrow(/did not accept/);
    expect(mocks.confirmTransaction).not.toHaveBeenCalled();
  });
});
