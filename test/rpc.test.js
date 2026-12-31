// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { installFetchMock } from "./helpers/fetch.js";
import {
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  checkRpcHealth,
  getMintDecimals,
  getNewTokenAccountRentLamports,
  getRentExemptLamports,
  getSolBalanceLamports,
  getTokenBalanceInfo,
} from "../lib/rpc.js";

const OWNER = "8aBKXBErcp1Bi5LmaeGnaXCj9ot7PE4T2wuqHQfeT5E6";
const MINT = "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN";
let rpcSeq = 0;
const nextUrl = () => `https://rpc${(rpcSeq += 1)}.test`;

function tokenAccount(owner, amount, decimals) {
  return {
    pubkey: "11111111111111111111111111111111",
    account: {
      owner,
      lamports: 2039280,
      executable: false,
      rentEpoch: 0,
      space: 165,
      data: { program: "spl-token", space: 165, parsed: { type: "account", info: { tokenAmount: { amount, decimals } } } },
    },
  };
}

function rpcRouter(results) {
  return installFetchMock((url, init, body) => {
    const result = results[body.method];
    if (result === undefined) throw new Error(`unexpected RPC method ${body.method}`);
    return { body: { jsonrpc: "2.0", id: body.id, result: typeof result === "function" ? result(body) : result } };
  });
}

let originalFetch;
beforeEach(() => {
  originalFetch = global.fetch;
});
afterEach(() => {
  global.fetch = originalFetch;
});

describe("read-only RPC helpers", () => {
  test("getSolBalanceLamports returns bigint lamports", async () => {
    const { calls } = rpcRouter({ getBalance: { context: { slot: 1 }, value: 1_500_000_000 } });
    await expect(getSolBalanceLamports(nextUrl(), OWNER)).resolves.toBe(1_500_000_000n);
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
  });

  test("getTokenBalanceInfo filters by mint and sums accounts across token programs", async () => {
    const { calls } = rpcRouter({
      getTokenAccountsByOwner: {
        context: { slot: 1 },
        value: [tokenAccount(TOKEN_PROGRAM_ID, "1000000", 6), tokenAccount(TOKEN_PROGRAM_ID, "2500000", 6)],
      },
    });
    await expect(getTokenBalanceInfo(nextUrl(), OWNER, MINT)).resolves.toEqual({
      amount: 3_500_000n,
      decimals: 6,
      programId: TOKEN_PROGRAM_ID,
    });
    expect(calls[0].body.params[1]).toEqual({ mint: MINT });
    expect(calls[0].body.params[2]).toMatchObject({ encoding: "jsonParsed" });
  });

  test("getTokenBalanceInfo reads Token-2022 accounts", async () => {
    rpcRouter({
      getTokenAccountsByOwner: { context: { slot: 1 }, value: [tokenAccount(TOKEN_2022_PROGRAM_ID, "42", 2)] },
    });
    await expect(getTokenBalanceInfo(nextUrl(), OWNER, MINT)).resolves.toEqual({
      amount: 42n,
      decimals: 2,
      programId: TOKEN_2022_PROGRAM_ID,
    });
  });

  test("getTokenBalanceInfo falls back to mint decimals when the wallet holds none", async () => {
    rpcRouter({
      getTokenAccountsByOwner: { context: { slot: 1 }, value: [] },
      getAccountInfo: {
        context: { slot: 1 },
        value: {
          owner: TOKEN_2022_PROGRAM_ID,
          lamports: 1,
          executable: false,
          rentEpoch: 0,
          space: 82,
          data: { program: "spl-token-2022", space: 82, parsed: { type: "mint", info: { decimals: 9 } } },
        },
      },
    });
    await expect(getTokenBalanceInfo(nextUrl(), OWNER, MINT)).resolves.toEqual({
      amount: 0n,
      decimals: 9,
      programId: null,
    });
  });

  test("getMintDecimals rejects accounts that are not token mints", async () => {
    rpcRouter({ getAccountInfo: { context: { slot: 1 }, value: null } });
    await expect(getMintDecimals(nextUrl(), MINT)).rejects.toThrow(/not an SPL Token or Token-2022 mint/);
  });

  test("getNewTokenAccountRentLamports is zero when the wallet already holds the mint", async () => {
    const { calls } = rpcRouter({
      getTokenAccountsByOwner: {
        context: { slot: 1 },
        value: [tokenAccount(TOKEN_PROGRAM_ID, "1", 6)],
      },
    });
    await expect(getNewTokenAccountRentLamports(nextUrl(), OWNER, MINT)).resolves.toBe(0n);
    expect(calls.map(({ body }) => body.method)).toEqual(["getTokenAccountsByOwner"]);
  });

  test("getNewTokenAccountRentLamports requests a 165-byte exemption for a new SPL account", async () => {
    const { calls } = rpcRouter({
      getTokenAccountsByOwner: { context: { slot: 1 }, value: [] },
      getAccountInfo: {
        context: { slot: 1 },
        value: {
          owner: TOKEN_PROGRAM_ID,
          lamports: 1,
          executable: false,
          rentEpoch: 0,
          space: 82,
          data: { program: "spl-token", space: 82, parsed: { type: "mint", info: { decimals: 6 } } },
        },
      },
      getMinimumBalanceForRentExemption: 2_039_280,
    });
    await expect(getNewTokenAccountRentLamports(nextUrl(), OWNER, MINT)).resolves.toBe(2_039_280n);
    expect(calls.map(({ body }) => body.method)).toEqual([
      "getTokenAccountsByOwner",
      "getAccountInfo",
      "getMinimumBalanceForRentExemption",
    ]);
    const rentCall = calls.find(({ body }) => body.method === "getMinimumBalanceForRentExemption");
    expect(String(rentCall.body.params[0])).toBe("165");
    expect(rentCall.init.signal).toBeInstanceOf(AbortSignal);
  });

  test("getRentExemptLamports requests an exemption for the given data length", async () => {
    const { calls } = rpcRouter({ getMinimumBalanceForRentExemption: 890_880 });
    await expect(getRentExemptLamports(nextUrl(), 0)).resolves.toBe(890_880n);
    const rentCall = calls.find(({ body }) => body.method === "getMinimumBalanceForRentExemption");
    expect(String(rentCall.body.params[0])).toBe("0");
  });

  test("getNewTokenAccountRentLamports requests a 182-byte exemption for a new Token-2022 account", async () => {
    const { calls } = rpcRouter({
      getTokenAccountsByOwner: { context: { slot: 1 }, value: [] },
      getAccountInfo: {
        context: { slot: 1 },
        value: {
          owner: TOKEN_2022_PROGRAM_ID,
          lamports: 1,
          executable: false,
          rentEpoch: 0,
          space: 82,
          data: { program: "spl-token-2022", space: 82, parsed: { type: "mint", info: { decimals: 6 } } },
        },
      },
      getMinimumBalanceForRentExemption: 2_100_000,
    });
    await expect(getNewTokenAccountRentLamports(nextUrl(), OWNER, MINT)).resolves.toBe(2_100_000n);
    const rentCall = calls.find(({ body }) => body.method === "getMinimumBalanceForRentExemption");
    expect(String(rentCall.body.params[0])).toBe("182");
  });

  test("checkRpcHealth resolves on ok and throws on JSON-RPC errors", async () => {
    rpcRouter({ getHealth: "ok" });
    await expect(checkRpcHealth(nextUrl())).resolves.toBe("ok");

    installFetchMock((url, init, body) => ({
      body: { jsonrpc: "2.0", id: body.id, error: { code: -32005, message: "Node is behind" } },
    }));
    await expect(checkRpcHealth(nextUrl())).rejects.toThrow(/behind/);
  });
});
