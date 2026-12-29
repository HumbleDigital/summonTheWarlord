#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HELP = `standards/check.mjs verifies copied baseline files against a SHA-256 hash manifest.

Usage:
  node standards/check.mjs [--root <dir>] [--manifest <path>] [--profile <name>]
  node standards/check.mjs --update [--root <dir>] [--manifest <path>]
  node standards/check.mjs --help

Options:
  --root <dir>       Directory containing the baseline files (default: cwd)
  --manifest <path>  Path to manifest JSON (default: standards/manifest.json)
  --profile <name>   Check only files in a named profile (e.g. node, python, infra)
  --update           Recompute SHA-256 hashes in the manifest (fleet-infra updates only)
  -h, --help         Show this help text
`;

export function sha256File(filePath) {
  const bytes = readFileSync(filePath);
  return createHash('sha256').update(bytes).digest('hex');
}

export function loadManifest(manifestPath) {
  if (!existsSync(manifestPath)) {
    throw new Error(`standards manifest not found: ${manifestPath}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (error) {
    throw new Error(
      `standards manifest is invalid JSON (${manifestPath}): ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!parsed || typeof parsed !== 'object' || !parsed.files || typeof parsed.files !== 'object') {
    throw new Error(`standards manifest missing "files" map: ${manifestPath}`);
  }
  const entries = Object.entries(parsed.files);
  if (entries.length === 0) {
    throw new Error(`standards manifest has no file entries: ${manifestPath}`);
  }
  for (const [name, hash] of entries) {
    if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash)) {
      throw new Error(`standards manifest has invalid sha256 for ${name}`);
    }
  }
  return parsed;
}

export function selectFiles(manifest, profile) {
  if (!profile || profile === 'all') {
    return Object.keys(manifest.files).sort();
  }
  const profiles = manifest.profiles;
  if (!profiles || !Array.isArray(profiles[profile])) {
    throw new Error(`unknown standards profile: ${profile}`);
  }
  return [...profiles[profile]].sort();
}

export function verifyStandards({ root, manifestPath, profile }) {
  const manifest = loadManifest(manifestPath);
  const targetFiles = selectFiles(manifest, profile);
  if (targetFiles.length === 0) {
    throw new Error(`standards profile "${profile}" selects zero files`);
  }
  const failures = [];
  const checked = [];

  for (const relPath of targetFiles) {
    const expected = manifest.files[relPath];
    if (!expected) {
      failures.push(`${relPath}: listed in profile but missing hash in manifest`);
      continue;
    }
    const fullPath = join(root, relPath);
    if (!existsSync(fullPath)) {
      failures.push(`${relPath}: missing baseline file (expected at ${fullPath})`);
      continue;
    }
    const actual = sha256File(fullPath);
    if (actual !== expected) {
      failures.push(
        `${relPath}: drift detected (expected ${expected.slice(0, 12)}..., got ${actual.slice(0, 12)}...)`,
      );
      continue;
    }
    checked.push(relPath);
  }

  return { ok: failures.length === 0, checked, failures };
}

export function updateManifest({ root, manifestPath }) {
  const manifest = loadManifest(manifestPath);
  const nextFiles = {};
  for (const relPath of Object.keys(manifest.files).sort()) {
    const fullPath = join(root, relPath);
    if (!existsSync(fullPath)) {
      throw new Error(`cannot update manifest: missing ${fullPath}`);
    }
    nextFiles[relPath] = sha256File(fullPath);
  }
  const updated = { ...manifest, files: nextFiles };
  writeFileSync(manifestPath, `${JSON.stringify(updated, null, 2)}\n`, 'utf8');
  return updated;
}

export function parseArgs(argv) {
  const opts = {
    root: process.cwd(),
    manifestPath: null,
    profile: null,
    update: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--update') {
      opts.update = true;
    } else if (arg === '--root') {
      const next = argv[++i];
      if (!next) throw new Error('--root requires a directory');
      opts.root = resolve(next);
    } else if (arg === '--manifest') {
      const next = argv[++i];
      if (!next) throw new Error('--manifest requires a file path');
      opts.manifestPath = resolve(next);
    } else if (arg === '--profile') {
      const next = argv[++i];
      if (!next) throw new Error('--profile requires a profile name');
      opts.profile = next;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (!opts.manifestPath) {
    const candidate = join(opts.root, 'manifest.json');
    const nestedRoot = join(opts.root, 'standards');
    const nested = join(nestedRoot, 'manifest.json');
    if (existsSync(nested)) {
      opts.manifestPath = nested;
      opts.root = nestedRoot;
    } else {
      opts.manifestPath = candidate;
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
  if (opts.update) {
    const updated = updateManifest({ root: opts.root, manifestPath: opts.manifestPath });
    console.log(`standards: updated ${Object.keys(updated.files).length} hashes in ${opts.manifestPath}`);
    return 0;
  }
  const result = verifyStandards({
    root: opts.root,
    manifestPath: opts.manifestPath,
    profile: opts.profile,
  });
  if (!result.ok) {
    console.error('standards: drift check FAILED:');
    for (const failure of result.failures) {
      console.error(`  - ${failure}`);
    }
    return 1;
  }
  console.log(`standards: OK (${result.checked.length} baseline files verified)`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(`standards: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
