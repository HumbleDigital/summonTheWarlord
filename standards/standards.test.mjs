import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { discoverVendoredTestFiles, loadManifest, parseArgs, runVendoredTests, selectFiles, verifyStandards } from './check.mjs';
import { checkCoverage, extractMetrics, ratchetBaseline } from './coverage-ratchet.mjs';

const STANDARDS_DIR = dirname(fileURLToPath(import.meta.url));
const MANIFEST_PATH = join(STANDARDS_DIR, 'manifest.json');
function detectProfile(manifest) {
  if (process.env.STANDARDS_TEST_PROFILE) return process.env.STANDARDS_TEST_PROFILE;
  if (Object.keys(manifest.files).every(f => existsSync(join(STANDARDS_DIR, f)))) return null;
  for (const [name, files] of Object.entries(manifest.profiles || {})) {
    if (files.every(f => existsSync(join(STANDARDS_DIR, f)))) return name;
  }
  return null;
}

describe('standards baseline configs and drift check', () => {
  it('validates canonical JSON configs and passes drift check on intact files', () => {
    const manifest = loadManifest(MANIFEST_PATH);
    assert.ok(Object.keys(manifest.files).length >= 5);
    const profile = detectProfile(manifest);
    const expected = selectFiles(manifest, profile);
    for (const jsonFile of ['prettier.baseline.json', 'tsconfig.baseline.json']) {
      if (expected.includes(jsonFile)) {
        JSON.parse(readFileSync(join(STANDARDS_DIR, jsonFile), 'utf8'));
      }
    }

    const res = verifyStandards({ root: STANDARDS_DIR, manifestPath: MANIFEST_PATH, profile });
    assert.equal(res.ok, true, 'expected ok, got failures: ' + res.failures.join('; '));
    assert.equal(res.checked.length, expected.length);
  });

  it('fails when a copied baseline file is edited', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'standards-edit-'));
    try {
      const manifest = loadManifest(MANIFEST_PATH);
      const profile = detectProfile(manifest);
      const expected = selectFiles(manifest, profile);
      const target = expected.find(f => f !== 'check.mjs') || expected[0];
      copyFileSync(MANIFEST_PATH, join(tmp, 'manifest.json'));
      for (const name of expected) {
        copyFileSync(join(STANDARDS_DIR, name), join(tmp, name));
      }
      writeFileSync(join(tmp, target), '# edited\n', 'utf8');

      const res = verifyStandards({
        root: tmp,
        manifestPath: join(tmp, 'manifest.json'),
        profile,
      });
      assert.equal(res.ok, false);
      assert.ok(res.failures.some(f => f.includes(target) && f.includes('drift')));
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('fails when a copied baseline file is removed', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'standards-rm-'));
    try {
      const manifest = loadManifest(MANIFEST_PATH);
      const profile = detectProfile(manifest);
      const expected = selectFiles(manifest, profile);
      const target = expected.find(f => f !== 'check.mjs') || expected[0];
      copyFileSync(MANIFEST_PATH, join(tmp, 'manifest.json'));
      for (const name of expected) {
        copyFileSync(join(STANDARDS_DIR, name), join(tmp, name));
      }
      unlinkSync(join(tmp, target));

      const res = verifyStandards({
        root: tmp,
        manifestPath: join(tmp, 'manifest.json'),
        profile,
      });
      assert.equal(res.ok, false);
      assert.ok(res.failures.some(f => f.includes(target) && f.includes('missing')));
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('resolves nested standards/ directory when invoked with no flags from repo root', () => {
    const repoRoot = resolve(STANDARDS_DIR, '..');
    const manifest = loadManifest(MANIFEST_PATH);
    const profile = detectProfile(manifest);
    const proc = spawnSync(
      process.execPath,
      [resolve(STANDARDS_DIR, 'check.mjs'), ...(profile ? ['--profile', profile] : [])],
      { cwd: repoRoot, encoding: 'utf8' },
    );
    assert.equal(proc.status, 0, 'default check.mjs failed: ' + proc.stderr);
    assert.ok(proc.stdout.includes('standards: OK'));
  });
  it('smoke tests CLI --help for check.mjs and coverage-ratchet.mjs', () => {
    for (const script of ['check.mjs', 'coverage-ratchet.mjs']) {
      const proc = spawnSync(process.execPath, [resolve(STANDARDS_DIR, script), '--help'], {
        encoding: 'utf8',
      });
      assert.equal(proc.status, 0, `${script} --help exited ${proc.status}: ${proc.stderr}`);
      assert.ok(proc.stdout.includes('Usage:'));
    }
  });
});

describe('coverage-ratchet', () => {
  it('extracts metrics from Istanbul, coverage.py, and flat JSON reports', () => {
    assert.deepEqual(
      extractMetrics({
        total: {
          lines: { pct: 81.234 },
          statements: { pct: 80.5 },
          functions: { pct: 75 },
          branches: { pct: 60.1 },
        },
      }),
      { lines: 81.23, statements: 80.5, functions: 75, branches: 60.1 },
    );
    assert.deepEqual(extractMetrics({ totals: { percent_covered: 72.456 } }), { lines: 72.46 });
    assert.deepEqual(extractMetrics({ lines: 90, branches: 70 }), { lines: 90, branches: 70 });
  });

  it('fails when coverage drops below baseline and passes when equal or higher', () => {
    const baseline = { lines: 80, functions: 75 };
    const pass = checkCoverage({ baseline, actual: { lines: 82, functions: 75 } });
    assert.equal(pass.ok, true);
    assert.equal(pass.improvements.length, 1);

    const fail = checkCoverage({ baseline, actual: { lines: 79.5, functions: 75 } });
    assert.equal(fail.ok, false);
    assert.ok(fail.regressions.some(r => r.includes('lines: 79.5% < baseline 80%')));
  });

  it('ratchets upward and refuses to lower baseline without --allow-decrease', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'ratchet-'));
    try {
      const bp = join(tmp, '.coverage-baseline.json');
      writeFileSync(bp, JSON.stringify({ lines: 80, functions: 70 }), 'utf8');

      const raised = ratchetBaseline({ baselinePath: bp, actual: { lines: 85, functions: 70 } });
      assert.deepEqual(raised, { lines: 85, functions: 70 });

      assert.throws(
        () => ratchetBaseline({ baselinePath: bp, actual: { lines: 84, functions: 70 } }),
        /refusing to lower lines baseline/,
      );

      const lowered = ratchetBaseline({
        baselinePath: bp,
        actual: { lines: 84, functions: 70 },
        allowDecrease: true,
      });
      assert.deepEqual(lowered, { lines: 84, functions: 70 });
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});


describe('standards --run-vendored-tests', () => {
  function setupConsumerRepo(tmp, releaseRelDir, testPass = true) {
    const stdDir = join(tmp, 'standards');
    const relDir = join(tmp, releaseRelDir);
    mkdirSync(stdDir, { recursive: true });
    mkdirSync(relDir, { recursive: true });
    const manifest = loadManifest(MANIFEST_PATH);
    const profile = detectProfile(manifest);
    copyFileSync(MANIFEST_PATH, join(stdDir, 'manifest.json'));
    for (const name of selectFiles(manifest, profile)) {
      copyFileSync(join(STANDARDS_DIR, name), join(stdDir, name));
    }
    writeFileSync(
      join(stdDir, 'sample-std.test.mjs'),
      "import { it } from 'node:test';\nimport assert from 'node:assert/strict';\nit('std ok', () => assert.equal(1, 1));\n",
      'utf8',
    );
    writeFileSync(
      join(relDir, 'sample-rel.test.mjs'),
      `import { it } from 'node:test';\nimport assert from 'node:assert/strict';\nit('rel check', () => assert.equal(1, ${testPass ? 1 : 2}));\n`,
      'utf8',
    );
    return { stdDir, relDir };
  }

  it('auto-discovers and runs vendored standards/ and fleet/release/ tests from consumer repo root', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'vendored-fleet-'));
    try {
      setupConsumerRepo(tmp, 'fleet/release', true);
      const proc = spawnSync(
        process.execPath,
        ['standards/check.mjs', '--root', 'standards', '--manifest', 'standards/manifest.json', ...(detectProfile(loadManifest(MANIFEST_PATH)) ? ['--profile', detectProfile(loadManifest(MANIFEST_PATH))] : []), '--run-vendored-tests'],
        { cwd: tmp, encoding: 'utf8' },
      );
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /standards: vendored tests OK \(2 test files passed\)/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('auto-discovers vendor/fleet-infra/release/ and fails verify when a vendored test fails', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'vendored-fail-'));
    try {
      setupConsumerRepo(tmp, 'vendor/fleet-infra/release', false);
      const proc = spawnSync(
        process.execPath,
        ['standards/check.mjs', '--root', 'standards', '--manifest', 'standards/manifest.json', ...(detectProfile(loadManifest(MANIFEST_PATH)) ? ['--profile', detectProfile(loadManifest(MANIFEST_PATH))] : []), '--run-vendored-tests'],
        { cwd: tmp, encoding: 'utf8' },
      );
      assert.notEqual(proc.status, 0);
      assert.match(proc.stderr, /vendored tests FAILED/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('passes --profile node --run-vendored-tests in a node-only consumer repo with copied standards.test.mjs and ledger.test.mjs', () => {
    if (process.env.STANDARDS_TEST_NESTED) return;
    const manifest = loadManifest(MANIFEST_PATH);
    if (!selectFiles(manifest, 'node').every(f => existsSync(join(STANDARDS_DIR, f)))) return;
    const tmp = mkdtempSync(join(tmpdir(), 'vendored-node-only-'));
    try {
      const stdDir = join(tmp, 'standards');
      mkdirSync(stdDir, { recursive: true });
      copyFileSync(MANIFEST_PATH, join(stdDir, 'manifest.json'));
      for (const name of selectFiles(manifest, 'node')) {
        copyFileSync(join(STANDARDS_DIR, name), join(stdDir, name));
      }
      copyFileSync(join(STANDARDS_DIR, 'coverage-ratchet.mjs'), join(stdDir, 'coverage-ratchet.mjs'));
      copyFileSync(join(STANDARDS_DIR, 'standards.test.mjs'), join(stdDir, 'standards.test.mjs'));
      copyFileSync(join(STANDARDS_DIR, 'ledger.test.mjs'), join(stdDir, 'ledger.test.mjs'));

      const proc = spawnSync(
        process.execPath,
        ['standards/check.mjs', '--root', 'standards', '--manifest', 'standards/manifest.json', '--profile', 'node', '--run-vendored-tests'],
        { cwd: tmp, env: { ...process.env, STANDARDS_TEST_NESTED: '1' }, encoding: 'utf8' },
      );
      assert.equal(proc.status, 0, proc.stderr || proc.stdout);
      assert.match(proc.stdout, /standards: vendored tests OK \(2 test files passed\)/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('supports explicit directories and fails closed on missing dirs or zero test files', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'vendored-explicit-'));
    try {
      const customDir = join(tmp, 'custom-vendor');
      mkdirSync(customDir, { recursive: true });
      const emptyCode = runVendoredTests({
        repoRoot: tmp,
        dirs: [customDir],
        log: () => {},
        error: () => {},
      });
      assert.equal(emptyCode, 1);

      assert.throws(
        () => discoverVendoredTestFiles({ repoRoot: tmp, dirs: [join(tmp, 'does-not-exist')] }),
        /vendored test directory not found/,
      );

      writeFileSync(
        join(customDir, 'only.test.mjs'),
        "import { it } from 'node:test';\nimport assert from 'node:assert/strict';\nit('ok', () => assert.ok(true));\n",
        'utf8',
      );
      const logs = [];
      const okCode = runVendoredTests({
        repoRoot: tmp,
        dirs: [customDir],
        log: m => logs.push(m),
        error: () => {},
        writeStdout: () => {},
        writeStderr: () => {},
      });
      assert.equal(okCode, 0);
      assert.ok(logs.some(l => l.includes('1 test file passed')));

      // In-process auto-discovery and failing exec branch coverage
      const autoDir = join(tmp, 'fleet', 'release');
      mkdirSync(autoDir, { recursive: true });
      writeFileSync(join(autoDir, 'auto.test.mjs'), '', 'utf8');
      const discovered = discoverVendoredTestFiles({ repoRoot: tmp, standardsRoot: customDir });
      assert.equal(discovered.length, 2);
      const errs = [];
      const failCode = runVendoredTests({
        repoRoot: tmp,
        dirs: [customDir],
        exec: () => ({ status: 1, stdout: 'out\n', stderr: 'err\n' }),
        log: () => {},
        error: m => errs.push(m),
        writeStdout: () => {},
        writeStderr: () => {},
      });
      assert.equal(failCode, 1);
      assert.ok(errs.some(e => e.includes('vendored tests FAILED')));

      const parsed = parseArgs(['--run-vendored-tests', customDir, '--profile', 'node']);
      assert.equal(parsed.runVendoredTests, true);
      assert.deepEqual(parsed.vendoredTestDirs, [resolve(customDir)]);
      assert.equal(parsed.profile, 'node');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
