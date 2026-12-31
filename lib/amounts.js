// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { SwapError } from "./errors.js";

const PERCENT_SCALE_DIGITS = 6;

function toPlainDecimal(value) {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new SwapError("Invalid amount.");
    }
    return value.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 20 });
  }
  return String(value).trim();
}

export function decimalToBaseUnits(value, decimals) {
  const text = toPlainDecimal(value);
  const match = /^(\d*)(?:\.(\d*))?$/.exec(text);
  if (!match || (match[1] === "" && !match[2])) {
    throw new SwapError(`Invalid amount: ${text}`);
  }
  const whole = match[1] || "0";
  const fraction = (match[2] || "").slice(0, decimals).padEnd(decimals, "0");
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction || "0");
}

export function percentOfBaseUnits(balance, percentText) {
  const raw = String(percentText).trim().replace(/%$/, "");
  const match = /^(\d*)(?:\.(\d*))?$/.exec(raw);
  const percent = Number(raw);
  if (!match || raw === "" || !Number.isFinite(percent) || percent <= 0 || percent > 100) {
    throw new SwapError(`Invalid percent: ${percentText}. Use a value above 0% and up to 100%.`);
  }
  const scaled = decimalToBaseUnits(raw, PERCENT_SCALE_DIGITS);
  return (BigInt(balance) * scaled) / (100n * 10n ** BigInt(PERCENT_SCALE_DIGITS));
}

export function formatBaseUnits(amount, decimals) {
  const value = BigInt(amount);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  const fraction = decimals > 0
    ? (abs % base).toString().padStart(decimals, "0").replace(/0+$/, "")
    : "";
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}
