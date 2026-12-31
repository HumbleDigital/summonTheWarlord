// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import {
  getBase64EncodedWireTransaction,
  getBase64Encoder,
  getSignatureFromTransaction,
  getTransactionDecoder,
  signTransaction,
} from "@solana/kit";
import { notify } from "../utils/notify.js";
import { logger } from "../utils/logger.js";
import { loadConfig } from "./config.js";
import { SwapError, formatOnChainError, formatSwapExecutionError } from "./errors.js";
import { AFFILIATE_FEE_BPS, quoteAndBuildSwap, sendTransaction } from "./swapClient.js";
import {
  getMintDecimals,
  getNewTokenAccountRentLamports,
  getRentExemptLamports,
  getSolBalanceLamports,
  getTokenBalanceInfo,
} from "./rpc.js";
import { decimalToBaseUnits, formatBaseUnits, percentOfBaseUnits } from "./amounts.js";
import { loadKeyPairSigner } from "./privateKey.js";
import {
  confirmTransaction,
  EXPIRED_MESSAGE,
  ON_CHAIN_FAILED_MESSAGE,
} from "./confirmTransaction.js";

export const WRAPPED_SOL_MINT = "So11111111111111111111111111111111111111112";
const SOL_DECIMALS = 9;
const SIGNATURE_LAMPORTS = 5_000n;

function configuredPriorityLamports(priorityFee) {
  if (priorityFee === "auto" || priorityFee === undefined || priorityFee === null || priorityFee === "") {
    return 0n;
  }
  const sol = Number(priorityFee);
  if (!Number.isFinite(sol) || sol <= 0) return 0n;
  return BigInt(Math.round(sol * 1e9));
}

function buyAmountWithinBudget(balance, reserve, priority, amount) {
  const input = BigInt(amount);
  const room = balance - reserve - priority;
  if (input + reserve + priority <= balance) return null;
  return room;
}

function isPercent(amount) {
  return typeof amount === "string" && amount.endsWith("%");
}

async function loadWalletSigner(cfg) {
  const { getPrivateKey } = await import("../utils/keychain.js");
  let raw;
  try {
    raw = await getPrivateKey();
  } catch (err) {
    if (cfg.notificationsEnabled !== false) {
      notify({
        title: "🔑 Keychain Missing",
        subtitle: "No private key found",
        message: "Run `summon keychain store` to add your wallet.",
        sound: "Ping",
      });
    }
    throw err;
  }
  return loadKeyPairSigner(raw);
}

/**
 * Decode Raptor's unsigned base64 transaction, sign it locally, and re-encode.
 * Throws if the wallet is not a required signer of the transaction.
 */
export async function signSwapTransaction(swapTransactionBase64, signer) {
  const transaction = getTransactionDecoder().decode(getBase64Encoder().encode(swapTransactionBase64));
  const signed = await signTransaction([signer.keyPair], transaction);
  return {
    signature: getSignatureFromTransaction(signed),
    wireTransaction: getBase64EncodedWireTransaction(signed),
  };
}

export async function resolveBuyAmount(amountSol, { rpcUrl, owner, mint, priorityFee } = {}) {
  const resolved = await resolveBuy(amountSol, { rpcUrl, owner, mint, priorityFee });
  return resolved.lamports;
}

async function resolveBuy(amountSol, { rpcUrl, owner, mint, priorityFee }) {
  if (amountSol === "auto") {
    throw new SwapError("Buying with 'auto' isn't supported. Use a number or '<percent>%'.");
  }
  if (!isPercent(amountSol)) {
    const lamports = decimalToBaseUnits(amountSol, SOL_DECIMALS);
    if (lamports <= 0n) {
      throw new SwapError("Buy amount rounds to 0 lamports (or SOL balance is empty).");
    }
    return { lamports };
  }

  if (!mint) {
    throw new SwapError("A percent buy needs the token mint.");
  }

  const balance = await getSolBalanceLamports(rpcUrl, owner);
  const tokenRent = await getNewTokenAccountRentLamports(rpcUrl, owner, mint);
  const walletRent = await getRentExemptLamports(rpcUrl, 0);
  const reserve = SIGNATURE_LAMPORTS + tokenRent + walletRent;
  const priority = configuredPriorityLamports(priorityFee);
  const requested = percentOfBaseUnits(balance, amountSol);
  const within = buyAmountWithinBudget(balance, reserve, priority, requested);
  const lamports = within === null ? requested : within;
  if (lamports <= 0n) {
    throw new SwapError(
      `Buy of ${amountSol} leaves no SOL after ${formatBaseUnits(reserve + priority, SOL_DECIMALS)} SOL for the network fee, wallet rent, and a token account. Lower the percent.`
    );
  }
  return { lamports, solBudget: { balance, reserve } };
}

export async function resolveSellAmount(mint, amount, { rpcUrl, owner }) {
  const { amount: balance, decimals } = await getTokenBalanceInfo(rpcUrl, owner, mint);
  let units;
  if (amount === "auto") {
    units = balance;
  } else if (isPercent(amount)) {
    units = percentOfBaseUnits(balance, amount);
  } else {
    units = decimalToBaseUnits(amount, decimals);
    if (units > balance) {
      throw new SwapError(
        `Insufficient token balance: have ${formatBaseUnits(balance, decimals)}, tried to sell ${amount}.`
      );
    }
  }
  if (units <= 0n) {
    throw new SwapError(balance === 0n ? "No token balance to sell." : "Sell amount rounds to 0.");
  }
  return { units, decimals };
}

function outputAmount(quote) {
  return quote?.tokenTransfers?.netOutput ?? quote?.amountOut ?? "0";
}

function toDecimalNumber(baseUnits, decimals) {
  if (decimals === null || decimals === undefined) return Number(baseUnits);
  return Number(formatBaseUnits(BigInt(baseUnits), decimals));
}

function describeFees(swap) {
  const priorityLamports = BigInt(swap?.prioritizationFeeLamports ?? 0);
  const percent = AFFILIATE_FEE_BPS / 100;
  return `${formatBaseUnits(priorityLamports, SOL_DECIMALS)} SOL priority + ${percent}% platform`;
}

async function executeSwap({ cfg, signer, quoteParams, failSubtitle, solBudget }) {
  const notificationsEnabled = cfg.notificationsEnabled !== false;
  const baseUrl = cfg.raptorBaseUrl;
  const notifyFailure = (message) => {
    if (notificationsEnabled) {
      notify({ title: "❌ Swap Failed", subtitle: failSubtitle, message, sound: "Basso" });
    }
  };

  let quote;
  let swap;
  let signed;
  let sent;
  let params = quoteParams;
  try {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      ({ quote, swap } = await quoteAndBuildSwap({
        baseUrl,
        quoteParams: params,
        userPublicKey: signer.address,
        priorityFee: cfg.priorityFee,
        priorityFeeLevel: cfg.priorityFeeLevel,
      }));
      if (!solBudget) break;
      const priority = BigInt(swap?.prioritizationFeeLamports ?? 0);
      const next = buyAmountWithinBudget(solBudget.balance, solBudget.reserve, priority, params.amount);
      if (next === null) break;
      if (next <= 0n || attempt === 2) {
        throw new SwapError(
          "Not enough SOL left for the network fee, wallet rent, and a token account. Lower the buy percent."
        );
      }
      params = { ...params, amount: next.toString() };
    }
    signed = await signSwapTransaction(swap.swapTransaction, signer);
    sent = await sendTransaction({ baseUrl, signedTransactionBase64: signed.wireTransaction });
  } catch (err) {
    const message = formatSwapExecutionError(err) || "Swap failed during execution.";
    notifyFailure(message);
    throw new SwapError(`Swap failed: ${message}`, {
      cause: err,
      details: signed ? { txid: signed.signature } : undefined,
    });
  }

  const txid = signed.signature;
  if (sent.signature && sent.signature !== txid) {
    logger.warn("Raptor returned a different signature than the locally signed transaction.", {
      local: txid,
      raptor: sent.signature,
    });
  }
  if (!sent.success) {
    notifyFailure("Raptor did not accept the transaction for sending.");
    throw new SwapError("Swap failed: Raptor did not accept the transaction for sending.", {
      details: { txid },
    });
  }

  let confirmation;
  try {
    confirmation = await confirmTransaction({ signature: txid, baseUrl });
  } catch (err) {
    const message = err?.message || "Could not read the transaction status.";
    notifyFailure(message);
    throw new SwapError(message, { cause: err, details: { txid } });
  }
  if (confirmation.status === "failed") {
    const failMessage = formatOnChainError(confirmation.err, ON_CHAIN_FAILED_MESSAGE);
    notifyFailure(failMessage);
    throw new SwapError(failMessage, { details: { txid, err: confirmation.err } });
  }
  if (confirmation.status === "expired") {
    notifyFailure(EXPIRED_MESSAGE);
    throw new SwapError(EXPIRED_MESSAGE, { details: { txid } });
  }

  return { txid, quote, swap, verificationStatus: confirmation.status, amount: params.amount };
}

/**
 * Buy tokens: spend a specific amount of SOL to acquire <mint>.
 * @param {string} mint       SPL token mint address
 * @param {number|string} amountSol  Amount in SOL to spend, or "<percent>%" of SOL balance
 * @param {{ cfg?: object, signer?: import("@solana/kit").KeyPairSigner }} [context]
 */
export async function buyToken(mint, amountSol, context = {}) {
  const cfg = context?.cfg ?? await loadConfig();
  const signer = context?.signer ?? await loadWalletSigner(cfg);
  const rpcUrl = cfg.rpcUrl;
  const notificationsEnabled = cfg.notificationsEnabled !== false;

  const { lamports, solBudget } = await resolveBuy(amountSol, {
    rpcUrl,
    owner: signer.address,
    mint,
    priorityFee: cfg.priorityFee,
  });
  const decimalsPromise = getMintDecimals(rpcUrl, mint).catch(() => null);

  const { txid, quote, swap, verificationStatus, amount } = await executeSwap({
    cfg,
    signer,
    failSubtitle: "Buy failed",
    solBudget,
    quoteParams: {
      inputMint: WRAPPED_SOL_MINT,
      outputMint: mint,
      amount: lamports.toString(),
      slippage: cfg.slippage,
      txVersion: cfg.txVersion,
      // Platform fee comes from the SOL spent (see swapClient.js getQuote).
      feeFromInput: true,
    },
  });

  const decimals = await decimalsPromise;
  const rawReceived = outputAmount(quote);
  const tokensReceivedDecimal = Number.isInteger(decimals)
    ? toDecimalNumber(rawReceived, decimals)
    : null;
  const tokensReceivedDisplay = tokensReceivedDecimal === null ? `${rawReceived} base units` : undefined;
  const totalFees = describeFees(swap);
  const priceImpact = quote.priceImpact;

  const shortMint = `${mint.slice(0, 4)}…${mint.slice(-4)}`;
  const spent = BigInt(amount);
  const amountSolDisplay = isPercent(amountSol)
    ? `${amountSol} of SOL balance (${formatBaseUnits(spent, SOL_DECIMALS)} SOL)`
    : `${formatBaseUnits(spent, SOL_DECIMALS)} SOL`;
  if (notificationsEnabled && verificationStatus === "confirmed") {
    notify({
      title: "🟢 Buy Completed",
      subtitle: `Token: ${shortMint}`,
      message: `Spent ${amountSolDisplay}\nReceived ${tokensReceivedDisplay ?? `${tokensReceivedDecimal.toFixed(4)} tokens`}`,
      sound: "Ping",
    });
  }
  return {
    txid,
    tokensReceivedDecimal,
    ...(tokensReceivedDisplay ? { tokensReceivedDisplay } : {}),
    totalFees,
    priceImpact,
    quote,
    verificationStatus,
  };
}

/**
 * Sell tokens: swap a specified amount (decimal, 'auto', or '<percent>%') back to SOL.
 * @param {string} mint      SPL token mint address
 * @param {number|string} amount  Decimal amount, "auto", or "<percent>%"
 * @param {{ cfg?: object, signer?: import("@solana/kit").KeyPairSigner }} [context]
 */
export async function sellToken(mint, amount, context = {}) {
  const cfg = context?.cfg ?? await loadConfig();
  const signer = context?.signer ?? await loadWalletSigner(cfg);
  const notificationsEnabled = cfg.notificationsEnabled !== false;

  const { units, decimals } = await resolveSellAmount(mint, amount, {
    rpcUrl: cfg.rpcUrl,
    owner: signer.address,
  });

  const { txid, quote, swap, verificationStatus } = await executeSwap({
    cfg,
    signer,
    failSubtitle: "Sell failed",
    quoteParams: {
      inputMint: mint,
      outputMint: WRAPPED_SOL_MINT,
      amount: units.toString(),
      slippage: cfg.slippage,
      txVersion: cfg.txVersion,
      // Platform fee comes from the SOL received (see swapClient.js getQuote).
      feeFromInput: false,
    },
  });

  const solReceivedDecimal = toDecimalNumber(outputAmount(quote), SOL_DECIMALS);
  const totalFees = describeFees(swap);
  const priceImpact = quote.priceImpact;

  const shortMint = `${mint.slice(0, 4)}…${mint.slice(-4)}`;
  const soldDisplay = `${formatBaseUnits(units, decimals)}${amount === "auto" ? " (full balance)" : ""}`;
  if (notificationsEnabled && verificationStatus === "confirmed") {
    notify({
      title: "🔴 Sell Completed",
      subtitle: `Token: ${shortMint}`,
      message: `Sold ${soldDisplay} tokens\nReceived ${solReceivedDecimal.toFixed(4)} SOL`,
      sound: "Ping",
    });
  }
  return { txid, solReceivedDecimal, totalFees, priceImpact, quote, verificationStatus };
}
