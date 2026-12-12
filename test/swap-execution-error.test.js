import { describe, expect, test } from "@jest/globals";

import { formatSwapExecutionError } from "../lib/errors.js";

describe("formatSwapExecutionError", () => {
  test("annotates stale Raptor quotes", () => {
    const msg = formatSwapExecutionError(
      new Error("Raptor /swap failed (HTTP 500): Failed to build swap: Execution plan expired")
    );
    expect(msg).toMatch(/Execution plan expired/);
    expect(msg).toMatch(/Rerun the trade/);
  });

  test("annotates Raptor 503s", () => {
    const msg = formatSwapExecutionError(Object.assign(new Error("Raptor /send-transaction failed (HTTP 503): down"), { status: 503 }));
    expect(msg).toMatch(/temporarily unavailable/i);
    expect(msg).toMatch(/doctor checks Raptor/i);
    expect(msg).not.toMatch(/rpcUrl|advancedTx|executionMode/);
  });

  test("annotates Raptor 422 no-route errors", () => {
    expect(formatSwapExecutionError(new Error("Raptor /quote failed (HTTP 422): No route found"))).toMatch(
      /no route/i
    );
  });

  test("passes through unrelated errors", () => {
    expect(formatSwapExecutionError(new Error("insufficient funds"))).toBe("insufficient funds");
  });
});
