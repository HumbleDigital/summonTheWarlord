// SPDX-License-Identifier: Apache-2.0
// Copyright Humble Digital LLC

export function formatPercent(value, { fallback = "N/A" } = {}) {
  const num = Number(value);
  return Number.isFinite(num) ? num.toFixed(2) : fallback;
}
