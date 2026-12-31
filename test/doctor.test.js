// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { beforeEach, describe, expect, jest, test } from "@jest/globals";

const BASE_CFG = {
  rpcUrl: "https://rpc.example",
  raptorBaseUrl: "https://raptor.example",
  slippage: 1,
  priorityFee: "auto",
  priorityFeeLevel: "medium",
  txVersion: "V0",
  notificationsEnabled: false,
};

const RPC_HINT = "Update `rpcUrl` via `summon config wizard`.";
const KEYCHAIN_HINT = "Run `summon keychain store`.";
const SWAP_HINT = "Rerun `summon doctor -v` and check `raptorBaseUrl` via `summon config wizard`.";

beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
});

async function loadDoctor({
  getPrivateKey = jest.fn().mockResolvedValue("private-key"),
  checkRpcHealth = jest.fn().mockResolvedValue("ok"),
  checkRaptorHealth = jest.fn().mockResolvedValue("OK"),
  getQuote = jest.fn().mockResolvedValue({ amountOut: "7845" }),
} = {}) {
  jest.unstable_mockModule("../lib/config.js", () => ({ loadConfig: jest.fn().mockResolvedValue(BASE_CFG) }));
  jest.unstable_mockModule("../utils/keychain.js", () => ({ getPrivateKey }));
  jest.unstable_mockModule("../utils/notify.js", () => ({ notify: jest.fn() }));
  jest.unstable_mockModule("../lib/rpc.js", () => ({ checkRpcHealth }));
  jest.unstable_mockModule("../lib/swapClient.js", () => ({ checkRaptorHealth, getQuote }));
  const { runDoctor } = await import("../lib/doctor.js");
  return { runDoctor, getPrivateKey, checkRpcHealth, checkRaptorHealth, getQuote };
}

const byName = (results, name) => results.find((item) => item.name === name);

describe("runDoctor", () => {
  test("all checks pass and the Raptor quote needs no wallet", async () => {
    const { runDoctor, checkRpcHealth, getQuote } = await loadDoctor();
    const results = await runDoctor();
    expect(byName(results, "rpc")).toMatchObject({ status: "ok" });
    expect(byName(results, "swap")).toMatchObject({ status: "ok", message: "Raptor reachable; quote OK." });
    expect(checkRpcHealth).toHaveBeenCalledWith("https://rpc.example");
    expect(getQuote).toHaveBeenCalledWith(expect.objectContaining({
      baseUrl: "https://raptor.example",
      amount: "100000",
      feeFromInput: true,
    }));
    expect(getQuote.mock.calls[0][0].userPublicKey).toBeUndefined();
  });

  test("hints for keychain and rpc failures; swap check still runs without a key", async () => {
    const { runDoctor, getQuote } = await loadDoctor({
      getPrivateKey: jest.fn().mockRejectedValue(
        new Error("Private key not found. Run `summon keychain store` to save it.")
      ),
      checkRpcHealth: jest.fn().mockRejectedValue(new Error("HTTP error (503)")),
    });
    const results = await runDoctor();
    expect(byName(results, "keychain")).toMatchObject({
      status: "fail",
      message: "No private key stored.",
      hint: KEYCHAIN_HINT,
    });
    expect(byName(results, "rpc")).toMatchObject({ status: "fail", hint: RPC_HINT });
    expect(byName(results, "swap")).toMatchObject({ status: "ok" });
    expect(getQuote).toHaveBeenCalledTimes(1);
  });

  test("swap hint when Raptor quote fails", async () => {
    const { runDoctor } = await loadDoctor({
      getQuote: jest.fn().mockRejectedValue(new Error("Raptor /quote failed (HTTP 422): no route")),
    });
    const results = await runDoctor({ verbose: true });
    expect(byName(results, "swap")).toMatchObject({
      status: "fail",
      message: "Raptor check failed.",
      details: "Raptor /quote failed (HTTP 422): no route",
      hint: SWAP_HINT,
    });
  });

  test("swap fails when /health is not OK and skips the quote", async () => {
    const { runDoctor, getQuote } = await loadDoctor({
      checkRaptorHealth: jest.fn().mockResolvedValue("DEGRADED"),
    });
    const results = await runDoctor();
    expect(byName(results, "swap")).toMatchObject({ status: "fail", hint: SWAP_HINT });
    expect(getQuote).not.toHaveBeenCalled();
  });

  test("reports unable to read private key for non-missing keychain errors", async () => {
    const { runDoctor } = await loadDoctor({
      getPrivateKey: jest.fn().mockRejectedValue(new Error("Failed to read private key from Keychain.")),
    });
    const results = await runDoctor({ verbose: true });
    expect(byName(results, "keychain")).toMatchObject({
      status: "fail",
      message: "Unable to read private key.",
      details: "Failed to read private key from Keychain.",
      hint: KEYCHAIN_HINT,
    });
  });
});
