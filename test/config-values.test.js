// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { test, expect } from "@jest/globals";

import { DEFAULT_CONFIG, parseConfigValue, normalizeConfigValue } from "../lib/config.js";

test("parseConfigValue coerces booleans and numbers", () => {
  expect(parseConfigValue("true")).toBe(true);
  expect(parseConfigValue("false")).toBe(false);
  expect(parseConfigValue("1.5")).toBe(1.5);
  expect(parseConfigValue("abc")).toBe("abc");
});

test("normalizeConfigValue validates slippage", () => {
  expect(normalizeConfigValue("slippage", 2, { strict: true })).toBe(2);
  expect(normalizeConfigValue("slippage", "auto", { strict: true })).toBe("auto");
  expect(() => normalizeConfigValue("slippage", -1, { strict: true })).toThrow();
});

test("normalizeConfigValue accepts priorityFee auto or number", () => {
  expect(normalizeConfigValue("priorityFee", "auto", { strict: true })).toBe("auto");
  expect(normalizeConfigValue("priorityFee", 0.1, { strict: true })).toBe(0.1);
});

test("normalizeConfigValue accepts notificationsEnabled boolean", () => {
  expect(normalizeConfigValue("notificationsEnabled", true, { strict: true })).toBe(true);
  expect(normalizeConfigValue("notificationsEnabled", "false", { strict: true })).toBe(false);
});

test("normalizeConfigValue validates priorityFeeLevel", () => {
  expect(normalizeConfigValue("priorityFeeLevel", "medium", { strict: true })).toBe("medium");
  expect(() => normalizeConfigValue("priorityFeeLevel", "unsafeMax", { strict: true })).toThrow();
});

test("normalizeConfigValue accepts https raptorBaseUrl and trims trailing slashes", () => {
  expect(normalizeConfigValue("raptorBaseUrl", " https://raptor.solanatracker.io/ ", { strict: true })).toBe(
    "https://raptor.solanatracker.io"
  );
});

test("normalizeConfigValue rejects non-https raptorBaseUrl", () => {
  expect(() => normalizeConfigValue("raptorBaseUrl", "http://localhost:8080", { strict: true })).toThrow(
    /https/
  );
  expect(() => normalizeConfigValue("raptorBaseUrl", "", { strict: true })).toThrow(/https/);
});

test("DEFAULT_CONFIG no longer carries executionMode or jito", () => {
  expect(Object.hasOwn(DEFAULT_CONFIG, "executionMode")).toBe(false);
  expect(Object.hasOwn(DEFAULT_CONFIG, "jito")).toBe(false);
});
