// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { test, expect, beforeEach, afterEach, jest } from "@jest/globals";
import os from "node:os";
import path from "node:path";
import fs from "fs-extra";

import {
  DEFAULT_CONFIG,
  getConfigPath,
  loadConfig,
  normalizeConfig,
  normalizeConfigValue,
  saveConfig,
} from "../lib/config.js";

let originalConfigHome;
let originalConfigPath;
let tempConfigHome;

beforeEach(async () => {
  originalConfigHome = process.env.SUMMON_CONFIG_HOME;
  originalConfigPath = process.env.SUMMON_CONFIG_PATH;
  tempConfigHome = await fs.mkdtemp(path.join(os.tmpdir(), "summon-config-"));
  process.env.SUMMON_CONFIG_HOME = tempConfigHome;
  delete process.env.SUMMON_CONFIG_PATH;
});

afterEach(async () => {
  if (originalConfigHome === undefined) {
    delete process.env.SUMMON_CONFIG_HOME;
  } else {
    process.env.SUMMON_CONFIG_HOME = originalConfigHome;
  }
  if (originalConfigPath === undefined) {
    delete process.env.SUMMON_CONFIG_PATH;
  } else {
    process.env.SUMMON_CONFIG_PATH = originalConfigPath;
  }

  if (tempConfigHome) {
    await fs.remove(tempConfigHome);
    tempConfigHome = undefined;
  }
});

test("getConfigPath respects SUMMON_CONFIG_PATH", () => {
  const customPath = path.join(os.tmpdir(), "custom-config.json");
  process.env.SUMMON_CONFIG_PATH = customPath;
  expect(getConfigPath()).toBe(customPath);
});

test("getConfigPath uses macOS Application Support on darwin", () => {
  const platformDesc = Object.getOwnPropertyDescriptor(process, "platform");
  delete process.env.SUMMON_CONFIG_HOME;
  delete process.env.SUMMON_CONFIG_PATH;
  Object.defineProperty(process, "platform", { value: "darwin", configurable: true });
  try {
    const configPath = getConfigPath();
    expect(configPath).toContain(path.join("Library", "Application Support", "summonTheWarlord", "config.json"));
  } finally {
    Object.defineProperty(process, "platform", platformDesc);
  }
});

test("getConfigPath uses XDG config dir on non-darwin platforms", () => {
  const platformDesc = Object.getOwnPropertyDescriptor(process, "platform");
  const originalXdg = process.env.XDG_CONFIG_HOME;
  delete process.env.SUMMON_CONFIG_HOME;
  delete process.env.SUMMON_CONFIG_PATH;
  Object.defineProperty(process, "platform", { value: "linux", configurable: true });
  try {
    delete process.env.XDG_CONFIG_HOME;
    expect(getConfigPath()).toBe(path.join(os.homedir(), ".config", "summonTheWarlord", "config.json"));
    process.env.XDG_CONFIG_HOME = "/tmp/xdg-test";
    expect(getConfigPath()).toBe(path.join("/tmp/xdg-test", "summonTheWarlord", "config.json"));
  } finally {
    Object.defineProperty(process, "platform", platformDesc);
    if (originalXdg === undefined) {
      delete process.env.XDG_CONFIG_HOME;
    } else {
      process.env.XDG_CONFIG_HOME = originalXdg;
    }
  }
});

test("normalizeConfigValue falls back to defaults when not strict", () => {
  expect(normalizeConfigValue("slippage", "bad", { strict: false })).toBe(DEFAULT_CONFIG.slippage);
  expect(normalizeConfigValue("priorityFee", "", { strict: false })).toBe(DEFAULT_CONFIG.priorityFee);
  expect(normalizeConfigValue("rpcUrl", "", { strict: false })).toBe(DEFAULT_CONFIG.rpcUrl);
});

test("normalizeConfigValue handles case-insensitive enums", () => {
  expect(normalizeConfigValue("priorityFeeLevel", "MeDiUm", { strict: true })).toBe("medium");
  expect(normalizeConfigValue("txVersion", "LeGaCy", { strict: true })).toBe("LEGACY");
  expect(normalizeConfigValue("txVersion", "v0", { strict: true })).toBe("V0");
  expect(normalizeConfigValue("txVersion", "v1", { strict: true })).toBe("V1");
});

test("normalizeConfigValue rejects invalid enums", () => {
  expect(() => normalizeConfigValue("priorityFeeLevel", 123, { strict: true })).toThrow();
  expect(() => normalizeConfigValue("txVersion", 99, { strict: true })).toThrow();
  expect(() => normalizeConfigValue("txVersion", "nope", { strict: true })).toThrow();
});

test("normalizeConfigValue leaves unknown keys alone", () => {
  expect(normalizeConfigValue("customKey", "custom", { strict: true })).toBe("custom");
});

test("normalizeConfigValue rejects invalid booleans and strings", () => {
  expect(() => normalizeConfigValue("notificationsEnabled", "maybe", { strict: true })).toThrow();
  expect(() => normalizeConfigValue("rpcUrl", 123, { strict: true })).toThrow();
});

test("normalizeConfigValue requires https:// for raptorBaseUrl", () => {
  expect(normalizeConfigValue("raptorBaseUrl", "https://raptor.example.com/", { strict: true })).toBe(
    "https://raptor.example.com"
  );
  expect(() => normalizeConfigValue("raptorBaseUrl", "http://raptor.example.com", { strict: true })).toThrow(
    /https/
  );
  expect(() => normalizeConfigValue("raptorBaseUrl", "not a url", { strict: true })).toThrow(/https/);
  expect(() => normalizeConfigValue("raptorBaseUrl", 42, { strict: true })).toThrow();
  expect(normalizeConfigValue("raptorBaseUrl", "ftp://x", { strict: false })).toBe(DEFAULT_CONFIG.raptorBaseUrl);
});

test("normalizeConfig removes deprecated keys and records warnings", () => {
  const { config, changed, warnings } = normalizeConfig({
    rpcUrl: "https://example",
    slippage: -1,
    priorityFee: -0.01,
    priorityFeeLevel: "HIGH",
    txVersion: "LEGACY",
    showQuoteDetails: "true",
    notificationsEnabled: "false",
    DEBUG_MODE: "false",
    executionMode: "basic",
    jito: { enabled: "true", tip: "0.002" },
    swapAPIKey: "secret",
    walletSecretKey: "legacy-secret",
  });

  expect(config.swapAPIKey).toBeUndefined();
  expect(config.walletSecretKey).toBeUndefined();
  expect(config.slippage).toBe(DEFAULT_CONFIG.slippage);
  expect(config.priorityFee).toBe(DEFAULT_CONFIG.priorityFee);
  expect(config.priorityFeeLevel).toBe("high");
  expect(config.txVersion).toBe("LEGACY");
  expect(config.showQuoteDetails).toBe(true);
  expect(config.notificationsEnabled).toBe(false);
  expect(Object.hasOwn(config, "DEBUG_MODE")).toBe(false);
  expect(Object.hasOwn(config, "jito")).toBe(false);
  expect(Object.hasOwn(config, "executionMode")).toBe(false);
  expect(changed).toBe(true);
  expect(warnings.length).toBeGreaterThanOrEqual(2);
});

test("normalizeConfig strips walletSecretKey and swapAPIKey", () => {
  const { config, changed } = normalizeConfig({
    rpcUrl: "https://example",
    swapAPIKey: "api-secret",
    walletSecretKey: "wallet-secret",
  });

  expect(config.swapAPIKey).toBeUndefined();
  expect(config.walletSecretKey).toBeUndefined();
  expect(changed).toBe(true);
});

test("loadConfig migrates a 2.x config on disk", async () => {
  const configPath = getConfigPath();
  await fs.ensureDir(path.dirname(configPath));
  await fs.writeJson(configPath, {
    rpcUrl: "https://rpc.solanatracker.io/public?advancedTx=true",
    slippage: 7,
    txVersion: "legacy",
    executionMode: "basic",
    jito: { enabled: true, tip: 0.0002 },
    walletSecretKey: "legacy-on-disk-secret",
    swapAPIKey: "legacy-api-key",
    DEBUG_MODE: true,
  });

  const cfg = await loadConfig();
  const stored = await fs.readJson(configPath);

  for (const view of [cfg, stored]) {
    expect(view.rpcUrl).toBe("https://api.mainnet-beta.solana.com");
    expect(view.raptorBaseUrl).toBe("https://raptor.solanatracker.io");
    expect(view.slippage).toBe(7);
    expect(view.txVersion).toBe("LEGACY");
    for (const key of ["walletSecretKey", "swapAPIKey", "executionMode", "jito", "DEBUG_MODE"]) {
      expect(Object.hasOwn(view, key)).toBe(false);
    }
  }
});

test.each([
  "https://rpc.solanatracker.io/public?advancedTx=true",
  "https://rpc.solanatracker.io/public",
])("normalizeConfig migrates legacy default rpcUrl %s to mainnet", (legacy) => {
  const { config, changed } = normalizeConfig({ rpcUrl: legacy });
  expect(config.rpcUrl).toBe("https://api.mainnet-beta.solana.com");
  expect(changed).toBe(true);
});

test("normalizeConfig keeps a custom rpcUrl, including custom SolanaTracker URLs", () => {
  for (const custom of [
    "https://my-rpc.example.com/?api-key=abc",
    "https://rpc-mainnet.solanatracker.io/?api_key=abc&advancedTx=true",
  ]) {
    expect(normalizeConfig({ rpcUrl: custom }).config.rpcUrl).toBe(custom);
  }
});

test("normalizeConfig throws when strict and invalid", () => {
  expect(() => normalizeConfig({ rpcUrl: "https://example", slippage: -1 }, { strict: true })).toThrow();
});

test("loadConfig handles invalid JSON even if backup fails", async () => {
  const configPath = getConfigPath();
  await fs.ensureDir(path.dirname(configPath));
  await fs.writeFile(configPath, "{ invalid json");
  const moveSpy = jest.spyOn(fs, "move").mockRejectedValueOnce(new Error("boom"));
  const pathExistsSpy = jest
    .spyOn(fs, "pathExists")
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(false);

  const cfg = await loadConfig();

  expect(cfg).toEqual(DEFAULT_CONFIG);
  moveSpy.mockRestore();
  pathExistsSpy.mockRestore();
});

test("loadConfig logs warnings for invalid values", async () => {
  const configPath = getConfigPath();
  await fs.ensureDir(path.dirname(configPath));
  await fs.writeJson(configPath, {
    rpcUrl: "https://example",
    slippage: -2,
    priorityFeeLevel: "nope",
  });

  const cfg = await loadConfig();

  expect(cfg.slippage).toBe(DEFAULT_CONFIG.slippage);
  expect(cfg.priorityFeeLevel).toBe(DEFAULT_CONFIG.priorityFeeLevel);
});

test("saveConfig writes normalized config and warns", async () => {
  const configPath = getConfigPath();
  await saveConfig({
    rpcUrl: "https://example",
    slippage: -10,
    priorityFee: "auto",
    priorityFeeLevel: "medium",
    txVersion: "V0",
    showQuoteDetails: true,
    notificationsEnabled: true,
  });
  const stored = await fs.readJson(configPath);
  expect(stored.slippage).toBe(DEFAULT_CONFIG.slippage);
});
