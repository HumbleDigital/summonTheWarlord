// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { jest } from "@jest/globals";
import {
  compileTransaction,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getBase64Encoder,
  getTransactionDecoder,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
} from "@solana/kit";
import bs58 from "bs58";
import { createSignerFromSecretKey } from "../../lib/privateKey.js";
import { generateTestKey } from "./keys.js";

export const MINT = "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN";
export const SOL = "So11111111111111111111111111111111111111112";
export const BASE_CFG = Object.freeze({
  rpcUrl: "https://rpc.example",
  raptorBaseUrl: "https://raptor.example",
  slippage: 1,
  priorityFee: "auto",
  priorityFeeLevel: "medium",
  txVersion: "V0",
  notificationsEnabled: false,
});

export async function makeSigner() {
  const key = generateTestKey();
  const signer = await createSignerFromSecretKey(Uint8Array.from(key.secretKey));
  return { key, signer };
}

/** Unsigned base64 v0 transaction with `feePayer` as the only signer, like Raptor's /swap output. */
export function unsignedSwapTransaction(feePayer) {
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(feePayer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(
      { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 100n },
      m
    )
  );
  return getBase64EncodedWireTransaction(compileTransaction(message));
}

export function signatureOf(wireBase64, address) {
  const tx = getTransactionDecoder().decode(getBase64Encoder().encode(wireBase64));
  const sig = tx.signatures[address];
  return sig ? bs58.encode(sig) : null;
}

export async function loadTrades({
  signer,
  cfg = BASE_CFG,
  quote = { amountIn: "100000000", amountOut: "12500000", priceImpact: 0.5 },
  solBalance = 2_000_000_000n,
  tokenBalance = { amount: 50_000_000n, decimals: 6, programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" },
  mintDecimals = 6,
  getMintDecimals,
  getNewTokenAccountRentLamports,
  getRentExemptLamports,
  quoteAndBuildSwap,
  sendTransaction,
  confirmTransaction,
  confirmation = { status: "confirmed", err: null },
  privateKey,
} = {}) {
  const mocks = {
    loadConfig: jest.fn().mockResolvedValue(cfg),
    notify: jest.fn(),
    getPrivateKey: jest.fn(async () => {
      if (!privateKey) throw new Error("Private key not found.");
      return privateKey;
    }),
    quoteAndBuildSwap: quoteAndBuildSwap ?? jest.fn(async ({ userPublicKey }) => ({
      quote,
      swap: {
        swapTransaction: unsignedSwapTransaction(userPublicKey),
        lastValidBlockHeight: 100,
        prioritizationFeeLamports: 9700,
        quoteResponse: quote,
      },
    })),
    sendTransaction: sendTransaction ?? jest.fn(async ({ signedTransactionBase64 }) => ({
      signature: signatureOf(signedTransactionBase64, signer.address),
      signature_base64: "",
      success: true,
    })),
    confirmTransaction: confirmTransaction ?? jest.fn().mockResolvedValue(confirmation),
    getSolBalanceLamports: jest.fn().mockResolvedValue(solBalance),
    getTokenBalanceInfo: jest.fn().mockResolvedValue(tokenBalance),
    getMintDecimals: getMintDecimals ?? jest.fn().mockResolvedValue(mintDecimals),
    getNewTokenAccountRentLamports: getNewTokenAccountRentLamports ?? jest.fn().mockResolvedValue(0n),
    getRentExemptLamports: getRentExemptLamports ?? jest.fn().mockResolvedValue(890_880n),
  };

  jest.unstable_mockModule("../../lib/config.js", () => ({ loadConfig: mocks.loadConfig }));
  jest.unstable_mockModule("../../utils/notify.js", () => ({ notify: mocks.notify }));
  jest.unstable_mockModule("../../utils/keychain.js", () => ({ getPrivateKey: mocks.getPrivateKey }));
  jest.unstable_mockModule("../../lib/swapClient.js", () => ({
    AFFILIATE_FEE_BPS: 40,
    quoteAndBuildSwap: mocks.quoteAndBuildSwap,
    sendTransaction: mocks.sendTransaction,
  }));
  jest.unstable_mockModule("../../lib/rpc.js", () => ({
    getSolBalanceLamports: mocks.getSolBalanceLamports,
    getTokenBalanceInfo: mocks.getTokenBalanceInfo,
    getMintDecimals: mocks.getMintDecimals,
    getNewTokenAccountRentLamports: mocks.getNewTokenAccountRentLamports,
    getRentExemptLamports: mocks.getRentExemptLamports,
  }));
  jest.unstable_mockModule("../../lib/confirmTransaction.js", () => ({
    confirmTransaction: mocks.confirmTransaction,
    ON_CHAIN_FAILED_MESSAGE: "Transaction failed on-chain. Check the explorer.",
    EXPIRED_MESSAGE: "Transaction expired before it landed. Nothing was swapped; rerun the trade.",
  }));

  const trades = await import("../../lib/trades.js");
  return { ...trades, mocks };
}
