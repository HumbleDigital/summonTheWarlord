// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { beforeEach, describe, expect, jest, test } from "@jest/globals";
import bs58 from "bs58";
import { BASE_CFG, MINT, SOL, loadTrades, makeSigner, signatureOf } from "./helpers/trades.js";

beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
});

describe("buyToken", () => {
  test("uses context cfg and signer, quotes lamports with fee from input, signs locally, sends via Raptor", async () => {
    const { signer } = await makeSigner();
    const { buyToken, mocks } = await loadTrades({ signer });
    const cfg = { ...BASE_CFG, slippage: 3 };

    const result = await buyToken(MINT, 0.1, { cfg, signer });

    expect(mocks.loadConfig).not.toHaveBeenCalled();
    expect(mocks.getPrivateKey).not.toHaveBeenCalled();
    expect(mocks.quoteAndBuildSwap).toHaveBeenCalledWith({
      baseUrl: "https://raptor.example",
      userPublicKey: signer.address,
      priorityFee: "auto",
      priorityFeeLevel: "medium",
      quoteParams: {
        inputMint: SOL,
        outputMint: MINT,
        amount: "100000000",
        slippage: 3,
        txVersion: "V0",
        feeFromInput: true,
      },
    });

    const [{ signedTransactionBase64, baseUrl }] = mocks.sendTransaction.mock.calls[0];
    expect(baseUrl).toBe("https://raptor.example");
    const sig = signatureOf(signedTransactionBase64, signer.address);
    expect(bs58.decode(sig).some((b) => b !== 0)).toBe(true);
    expect(result.txid).toBe(sig);
    expect(mocks.confirmTransaction).toHaveBeenCalledWith({ signature: sig, baseUrl: "https://raptor.example" });

    expect(result).toMatchObject({
      verificationStatus: "confirmed",
      tokensReceivedDecimal: 12.5,
      priceImpact: 0.5,
      totalFees: "0.0000097 SOL priority + 0.4% platform",
    });
  });

  test("a 100% buy reserves wallet rent and the signature fee, then the built priority fee", async () => {
    const { signer } = await makeSigner();
    const { buyToken, mocks } = await loadTrades({ signer, solBalance: 2_000_000_000n });
    await buyToken(MINT, "100%", { cfg: { ...BASE_CFG, notificationsEnabled: true }, signer });
    expect(mocks.getRentExemptLamports).toHaveBeenCalledWith("https://rpc.example", 0);
    expect(mocks.quoteAndBuildSwap.mock.calls.map(([args]) => args.quoteParams.amount)).toEqual([
      "1999104120",
      "1999094420",
    ]);
    expect(mocks.notify).toHaveBeenCalledWith(expect.objectContaining({
      title: "🟢 Buy Completed",
      message: expect.stringContaining("1.99909442 SOL"),
    }));
  });

  test("a percent buy reserves token-account rent and a fixed priority fee before quoting", async () => {
    const { signer } = await makeSigner();
    const { buyToken, mocks } = await loadTrades({
      signer,
      solBalance: 2_000_000_000n,
      getNewTokenAccountRentLamports: jest.fn().mockResolvedValue(2_039_280n),
    });
    await buyToken(MINT, "100%", { cfg: { ...BASE_CFG, priorityFee: 0.001 }, signer });
    expect(mocks.quoteAndBuildSwap).toHaveBeenCalledTimes(1);
    expect(mocks.quoteAndBuildSwap.mock.calls[0][0].quoteParams.amount).toBe("1996064840");
  });

  test("a percent buy without a mint fails before any RPC call", async () => {
    const { signer } = await makeSigner();
    const { resolveBuyAmount, mocks } = await loadTrades({ signer });
    await expect(
      resolveBuyAmount("50%", { rpcUrl: "https://rpc.example", owner: signer.address })
    ).rejects.toThrow(/mint/);
    expect(mocks.getSolBalanceLamports).not.toHaveBeenCalled();
    expect(mocks.getNewTokenAccountRentLamports).not.toHaveBeenCalled();
  });

  test("does not send when the built priority fee exceeds the balance", async () => {
    const { signer } = await makeSigner();
    const { buyToken, mocks } = await loadTrades({ signer, solBalance: 2_000_000_000n });
    mocks.quoteAndBuildSwap.mockImplementation(async () => ({
      quote: { amountIn: "1", amountOut: "1", priceImpact: 0 },
      swap: { swapTransaction: "AAAA", prioritizationFeeLamports: 2_000_000_000 },
    }));
    await expect(buyToken(MINT, "100%", { cfg: BASE_CFG, signer })).rejects.toThrow(/wallet rent/);
    expect(mocks.quoteAndBuildSwap).toHaveBeenCalledTimes(1);
    expect(mocks.sendTransaction).not.toHaveBeenCalled();
  });

  test("does not send when a second quote still does not leave the wallet rent-exempt", async () => {
    const { signer } = await makeSigner();
    const { buyToken, mocks } = await loadTrades({ signer, solBalance: 2_000_000_000n });
    mocks.quoteAndBuildSwap.mockImplementation(async () => ({
      quote: { amountIn: "1", amountOut: "1", priceImpact: 0 },
      swap: {
        swapTransaction: "AAAA",
        prioritizationFeeLamports: mocks.quoteAndBuildSwap.mock.calls.length === 1 ? 9_700 : 1_000_000_000,
      },
    }));
    await expect(buyToken(MINT, "100%", { cfg: BASE_CFG, signer })).rejects.toThrow(/wallet rent/);
    expect(mocks.quoteAndBuildSwap).toHaveBeenCalledTimes(2);
    expect(mocks.sendTransaction).not.toHaveBeenCalled();
  });

  test("rejects a percent buy that cannot pay the network fee", async () => {
    const { signer } = await makeSigner();
    const { buyToken, mocks } = await loadTrades({ signer, solBalance: 4_000n });
    await expect(buyToken(MINT, "100%", { cfg: BASE_CFG, signer })).rejects.toThrow(/network fee/);
    expect(mocks.quoteAndBuildSwap).not.toHaveBeenCalled();
  });

  test("percent buys use the SOL balance from the read-only RPC", async () => {
    const { signer } = await makeSigner();
    const { buyToken, mocks } = await loadTrades({ signer, solBalance: 2_000_000_000n });
    await buyToken(MINT, "25%", { cfg: BASE_CFG, signer });
    expect(mocks.getSolBalanceLamports).toHaveBeenCalledWith("https://rpc.example", signer.address);
    expect(mocks.quoteAndBuildSwap.mock.calls[0][0].quoteParams.amount).toBe("500000000");
  });

  test("rejects auto and zero-lamport buys before quoting", async () => {
    const { signer } = await makeSigner();
    const { buyToken, mocks } = await loadTrades({ signer });
    await expect(buyToken(MINT, "auto", { cfg: BASE_CFG, signer })).rejects.toThrow(/auto/);
    await expect(buyToken(MINT, 1e-12, { cfg: BASE_CFG, signer })).rejects.toThrow(/0 lamports/);
    expect(mocks.quoteAndBuildSwap).not.toHaveBeenCalled();
  });

  test("loads config and the keychain signer when no context is given", async () => {
    const { key, signer } = await makeSigner();
    const { buyToken, mocks } = await loadTrades({ signer, privateKey: bs58.encode(key.secretKey) });
    await buyToken(MINT, 0.25);
    expect(mocks.loadConfig).toHaveBeenCalledTimes(1);
    expect(mocks.getPrivateKey).toHaveBeenCalledTimes(1);
    expect(mocks.quoteAndBuildSwap.mock.calls[0][0].userPublicKey).toBe(key.address);
  });

  test("notifies and rethrows when the keychain has no key", async () => {
    const { signer } = await makeSigner();
    const { buyToken, mocks } = await loadTrades({ signer, cfg: { ...BASE_CFG, notificationsEnabled: true } });
    await expect(buyToken(MINT, 0.1)).rejects.toThrow(/not found/);
    expect(mocks.notify).toHaveBeenCalledWith(expect.objectContaining({ title: "🔑 Keychain Missing" }));
  });

  test("prefers Token-2022 netOutput when present", async () => {
    const { signer } = await makeSigner();
    const quote = { amountOut: "12500000", tokenTransfers: { netOutput: "12000000" }, priceImpact: 0 };
    const { buyToken } = await loadTrades({ signer, quote });
    const result = await buyToken(MINT, 0.1, { cfg: BASE_CFG, signer });
    expect(result.tokensReceivedDecimal).toBe(12);
  });
});

describe("sellToken", () => {
  test("auto sells the full balance with fee from output", async () => {
    const { signer } = await makeSigner();
    const quote = { amountOut: "2250000000", priceImpact: 0.1 };
    const { sellToken, mocks } = await loadTrades({ signer, quote });
    const result = await sellToken(MINT, "auto", { cfg: BASE_CFG, signer });
    expect(mocks.getTokenBalanceInfo).toHaveBeenCalledWith("https://rpc.example", signer.address, MINT);
    expect(mocks.quoteAndBuildSwap.mock.calls[0][0].quoteParams).toEqual({
      inputMint: MINT,
      outputMint: SOL,
      amount: "50000000",
      slippage: 1,
      txVersion: "V0",
      feeFromInput: false,
    });
    expect(result.solReceivedDecimal).toBe(2.25);
  });

  test("percent and fixed sells convert with mint decimals", async () => {
    const { signer } = await makeSigner();
    const { sellToken, mocks } = await loadTrades({ signer });
    await sellToken(MINT, "10%", { cfg: BASE_CFG, signer });
    await sellToken(MINT, 12.5, { cfg: BASE_CFG, signer });
    const amounts = mocks.quoteAndBuildSwap.mock.calls.map(([args]) => args.quoteParams.amount);
    expect(amounts).toEqual(["5000000", "12500000"]);
  });

  test("rejects selling more than the balance", async () => {
    const { signer } = await makeSigner();
    const { sellToken, mocks } = await loadTrades({ signer });
    await expect(sellToken(MINT, 51, { cfg: BASE_CFG, signer })).rejects.toThrow(/Insufficient token balance/);
    expect(mocks.quoteAndBuildSwap).not.toHaveBeenCalled();
  });

  test("rejects selling an empty balance", async () => {
    const { signer } = await makeSigner();
    const { sellToken, mocks } = await loadTrades({
      signer,
      tokenBalance: { amount: 0n, decimals: 6, programId: null },
    });
    await expect(sellToken(MINT, "auto", { cfg: BASE_CFG, signer })).rejects.toThrow(/No token balance/);
    expect(mocks.quoteAndBuildSwap).not.toHaveBeenCalled();
  });
});
