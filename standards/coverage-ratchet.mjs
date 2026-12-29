#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HELP = `standards/coverage-ratchet.mjs enforces that test coverage never drops below the committed baseline.

Usage:
  node standards/coverage-ratchet.mjs --report <path> [--baseline <path>] [--tolerance <pct>]
  node standards/coverage-ratchet.mjs --report <path> [--baseline <path>] --update [--allow-decrease]
  node standards/coverage-ratchet.mjs --help

Supported report formats:
  - Jest / Vitest / Istanbul coverage-summary.json ({ total: { lines: { pct }, ... } })
  - Python coverage.py JSON ({ totals: { percent_covered } })
  - Flat JSON ({ lines, statements, functions, branches })
`;

const METRICS = ['lines', 'statements', 'functions', 'branches'];

export function extractMetrics(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('coverage report must be a JSON object');
  }
  // Istanbul / Jest / Vitest coverage-summary.json
  if (raw.total && typeof raw.total === 'object') {
    const out = {};
    for (const key of METRICS) {
      const pct = raw.total[key]?.pct;
      if (typeof pct === 'number' && Number.isFinite(pct)) {
        out[key] = roundPct(pct);
      }
    }
    if (Object.keys(out).length > 0) return out;
  }
  // Python coverage.py JSON
  if (raw.totals && typeof raw.totals === 'object') {
    const pct = raw.totals.percent_covered;
    if (typeof pct === 'number' && Number.isFinite(pct)) {
      return { lines: roundPct(pct) };
    }
  }
  // Flat JSON ({ lines, statements, functions, branches })
  const flat = {};
  for (const key of METRICS) {
    if (typeof raw[key] === 'number' && Number.isFinite(raw[key])) {
      flat[key] = roundPct(raw[key]);
    }
  }
  if (Object.keys(flat).length > 0) return flat;
  throw new Error('unrecognized coverage report format');
}

function roundPct(value) {
  return Math.round(value * 100) / 100;
}

export function loadBaseline(baselinePath) {
  if (!existsSync(baselinePath)) {
    throw new Error(`coverage baseline not found: ${baselinePath}`);
  }
  const parsed = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const metrics = extractMetrics(parsed);
  if (Object.keys(metrics).length === 0) {
    throw new Error(`coverage baseline has no metrics: ${baselinePath}`);
  }
  return metrics;
}

export function checkCoverage({ baseline, actual, tolerance = 0 }) {
  const regressions = [];
  const improvements = [];
  const compared = [];

  for (const [metric, minPct] of Object.entries(baseline)) {
    const got = actual[metric];
    if (typeof got !== 'number' || !Number.isFinite(got)) {
      regressions.push(`${metric}: missing from coverage report (baseline ${minPct}%)`);
      continue;
    }
    compared.push({ metric, baseline: minPct, actual: got });
    if (got + tolerance < minPct) {
      const delta = roundPct(got - minPct);
      regressions.push(`${metric}: ${got}% < baseline ${minPct}% (${delta}%)`);
    } else if (got > minPct) {
      improvements.push(`${metric}: ${minPct}% -> ${got}%`);
    }
  }

  return { ok: regressions.length === 0, compared, regressions, improvements };
}

export function ratchetBaseline({ baselinePath, actual, allowDecrease = false }) {
  const current = existsSync(baselinePath) ? loadBaseline(baselinePath) : {};
  const next = { ...current };
  const keys = new Set([...Object.keys(current), ...Object.keys(actual)]);
  for (const key of METRICS) {
    if (!keys.has(key)) continue;
    const prev = current[key];
    const got = actual[key];
    if (typeof got !== 'number') continue;
    if (typeof prev === 'number' && got < prev && !allowDecrease) {
      throw new Error(
        `refusing to lower ${key} baseline from ${prev}% to ${got}% (pass --allow-decrease to override)`,
      );
    }
    next[key] = typeof prev === 'number' && !allowDecrease ? Math.max(prev, got) : got;
  }
  writeFileSync(baselinePath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return next;
}

export function parseArgs(argv) {
  const opts = {
    baselinePath: resolve(process.cwd(), '.coverage-baseline.json'),
    reportPath: null,
    tolerance: 0,
    update: false,
    allowDecrease: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--update') {
      opts.update = true;
    } else if (arg === '--allow-decrease') {
      opts.allowDecrease = true;
    } else if (arg === '--baseline') {
      const next = argv[++i];
      if (!next) throw new Error('--baseline requires a file path');
      opts.baselinePath = resolve(next);
    } else if (arg === '--report') {
      const next = argv[++i];
      if (!next) throw new Error('--report requires a file path');
      opts.reportPath = resolve(next);
    } else if (arg === '--tolerance') {
      const next = Number(argv[++i]);
      if (!Number.isFinite(next) || next < 0) throw new Error('--tolerance must be a non-negative number');
      opts.tolerance = next;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return opts;
}

export function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) {
    console.log(HELP);
    return 0;
  }
  if (!opts.reportPath) {
    throw new Error('--report <path> is required');
  }
  if (!existsSync(opts.reportPath)) {
    throw new Error(`coverage report not found: ${opts.reportPath}`);
  }
  const actual = extractMetrics(JSON.parse(readFileSync(opts.reportPath, 'utf8')));
  if (opts.update) {
    const next = ratchetBaseline({
      baselinePath: opts.baselinePath,
      actual,
      allowDecrease: opts.allowDecrease,
    });
    console.log(`coverage-ratchet: updated ${opts.baselinePath} (${JSON.stringify(next)})`);
    return 0;
  }
  const baseline = loadBaseline(opts.baselinePath);
  const result = checkCoverage({ baseline, actual, tolerance: opts.tolerance });
  if (!result.ok) {
    console.error('coverage-ratchet: FAILED — coverage dropped below baseline:');
    for (const line of result.regressions) {
      console.error(`  - ${line}`);
    }
    return 1;
  }
  const summary = result.compared.map(c => `${c.metric}=${c.actual}% (min ${c.baseline}%)`).join(', ');
  console.log(`coverage-ratchet: OK (${summary})`);
  if (result.improvements.length > 0) {
    console.log(`coverage-ratchet: improved (${result.improvements.join(', ')}); rerun with --update to ratchet baseline`);
  }
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(`coverage-ratchet: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
