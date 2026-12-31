// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

import { describe, expect, test } from "@jest/globals";
import { decimalToBaseUnits, formatBaseUnits, percentOfBaseUnits } from "../lib/amounts.js";

describe("decimalToBaseUnits", () => {
  test("converts SOL and token amounts exactly", () => {
    expect(decimalToBaseUnits(0.1, 9)).toBe(100_000_000n);
    expect(decimalToBaseUnits(0.3, 9)).toBe(300_000_000n);
    expect(decimalToBaseUnits("12.5", 6)).toBe(12_500_000n);
    expect(decimalToBaseUnits(100, 0)).toBe(100n);
  });

  test("handles exponent-form numbers", () => {
    expect(decimalToBaseUnits(1e-7, 9)).toBe(100n);
    expect(decimalToBaseUnits(1e21, 0)).toBe(10n ** 21n);
  });

  test("truncates digits past the mint decimals", () => {
    expect(decimalToBaseUnits("1.1234567", 6)).toBe(1_123_456n);
    expect(decimalToBaseUnits(0.0000000001, 9)).toBe(0n);
  });

  test("rejects non-numeric input", () => {
    expect(() => decimalToBaseUnits("abc", 9)).toThrow(/Invalid amount/);
    expect(() => decimalToBaseUnits("-1", 9)).toThrow(/Invalid amount/);
    expect(() => decimalToBaseUnits(".", 9)).toThrow(/Invalid amount/);
  });
});

describe("percentOfBaseUnits", () => {
  test("applies percents and rounds down", () => {
    expect(percentOfBaseUnits(2_000_000_000n, "25%")).toBe(500_000_000n);
    expect(percentOfBaseUnits(1000n, "100%")).toBe(1000n);
    expect(percentOfBaseUnits(999n, "50%")).toBe(499n);
    expect(percentOfBaseUnits(1_000_000n, "0.5%")).toBe(5000n);
  });

  test("rejects out-of-range percents", () => {
    for (const bad of ["0%", "150%", "abc%", "%", "-5%"]) {
      expect(() => percentOfBaseUnits(100n, bad)).toThrow(/Invalid percent/);
    }
  });
});

describe("formatBaseUnits", () => {
  test("formats with trimmed trailing zeros", () => {
    expect(formatBaseUnits(100_000_000n, 9)).toBe("0.1");
    expect(formatBaseUnits(12_500_000n, 6)).toBe("12.5");
    expect(formatBaseUnits(5n, 0)).toBe("5");
    expect(formatBaseUnits("1000000000", 9)).toBe("1");
  });
});
