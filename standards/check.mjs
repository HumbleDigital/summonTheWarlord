#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HELP = `standards/check.mjs verifies copied baseline files against a SHA-256 hash manifest.

Usage:
  node standards/check.mjs [--root <dir>] [--manifest <path>] [--profile <name>] [--run-vendored-tests [dir...]]
  node standards/check.mjs --update [--root <dir>] [--manifest <path>]
  node standards/check.mjs --update-ledger-baseline [--root <dir>] [--manifest <path>] [--repo-root <dir>]
  node standards/check.mjs --init-ledger-baseline [--root <dir>] [--manifest <path>] [--repo-root <dir>]
  node standards/check.mjs --help

Options:
  --root <dir>       Directory containing the baseline files (default: cwd)
  --manifest <path>  Path to manifest JSON (default: standards/manifest.json)
  --profile <name>   Check only files in a named profile (e.g. node, python, infra)
  --update           Recompute SHA-256 hashes in the manifest (fleet-infra updates only)
  --repo-root <dir>  Repository containing legacy exception ledgers (default: git root)
  --update-ledger-baseline  Refresh .standards-ledger-baseline.json; only shrinking is allowed
  --init-ledger-baseline    Create the initial ledger baseline once, when adopting standards
  --run-vendored-tests [dir...]  Discover and run vendored *.test.mjs suites (standards/ and release runner)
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
      { cause: error },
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

// Legacy exception ledgers live at the repository root, one file per tool.
export const LEDGER_BASELINE = '.standards-ledger-baseline.json';
export const LEDGER_FILES = {
  ruff: 'ruff.factory.toml',
  mypy: 'mypy-exceptions.ini',
  eslint: 'eslint-exceptions.json',
};

function object() {
  return Object.create(null);
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseCount(value, context) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(context + ': count must be a non-negative integer');
  }
  return value;
}

function validateEntryName(tool, name, context) {
  if (
    typeof name !== 'string' ||
    name.length === 0 ||
    name.startsWith('/') ||
    /^[A-Za-z]:/.test(name) ||
    name.includes('\\') ||
    /[*?{}[\]]/.test(name) ||
    name.split('/').some(part => part === '..' || part === '.' || part === '')
  ) {
    throw new Error(
      context + ': exception must name one exact existing file or module, without globs: ' + name,
    );
  }
  if (tool === 'mypy' && !/^[\w]+(\.[\w]+)*$/.test(name)) {
    throw new Error(context + ': invalid mypy module: ' + name);
  }
}

// A small, fail-closed TOML reader for Ruff's standalone ledger files.
function parseRuff(text, context) {
  let pos = 0;
  const data = object();
  let table = data;
  const counts = object();
  let tablePath = [];
  const seenTables = new Set();

  const fail = message => {
    const line = text.slice(0, pos).split('\n').length;
    throw new Error(context + ':' + line + ': ' + message);
  };

  const horizontal = () => {
    while (text[pos] === ' ' || text[pos] === '\t' || text[pos] === '\r') pos += 1;
  };

  const skipSpace = newlines => {
    while (pos < text.length) {
      const c = text[pos];
      if (c === ' ' || c === '\t' || c === '\r' || (newlines && c === '\n')) {
        pos += 1;
      } else if (c === '#') {
        while (pos < text.length && text[pos] !== '\n') pos += 1;
      } else {
        break;
      }
    }
  };

  function string() {
    const quote = text[pos];
    if (quote !== '"' && quote !== "'") fail('expected a string');
    if (text.startsWith(quote.repeat(3), pos)) fail('multiline strings are not supported in ledgers');
    pos += 1;
    let value = '';
    while (pos < text.length) {
      const c = text[pos++];
      if (c === quote) return value;
      if (c === '\n') fail('unterminated string');
      if (quote === '"' && c === '\\') {
        const escaped = text[pos++];
        const escapes = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', '"': '"', '\\': '\\' };
        if (Object.hasOwn(escapes, escaped)) {
          value += escapes[escaped];
        } else if (escaped === 'u' || escaped === 'U') {
          const length = escaped === 'u' ? 4 : 8;
          const hex = text.slice(pos, pos + length);
          if (hex.length !== length || !/^[0-9a-fA-F]+$/.test(hex)) fail('invalid string escape');
          const code = Number.parseInt(hex, 16);
          if (code > 0x10ffff) fail('invalid Unicode escape');
          value += String.fromCodePoint(code);
          pos += length;
        } else {
          fail('invalid string escape');
        }
      } else {
        value += c;
      }
    }
    return fail('unterminated string');
  }

  function key() {
    horizontal();
    const parts = [];
    while (true) {
      horizontal();
      if (text[pos] === '"' || text[pos] === "'") {
        parts.push(string());
      } else {
        const match = /^[A-Za-z0-9_-]+/.exec(text.slice(pos));
        if (!match) fail('expected a key');
        parts.push(match[0]);
        pos += match[0].length;
      }
      horizontal();
      if (text[pos] !== '.') break;
      pos += 1;
    }
    return parts;
  }

  function child(container, name) {
    if (!Object.hasOwn(container, name)) container[name] = object();
    if (!isObject(container[name])) fail('conflicting TOML key: ' + name);
    return container[name];
  }

  function assign(container, parts, value) {
    let target = container;
    for (const part of parts.slice(0, -1)) target = child(target, part);
    const name = parts[parts.length - 1];
    if (Object.hasOwn(target, name)) fail('duplicate TOML key: ' + parts.join('.'));
    target[name] = value;
  }

  function value() {
    skipSpace(true);
    const c = text[pos];
    if (c === '"' || c === "'") return string();
    if (c === '[') {
      pos += 1;
      const values = [];
      while (true) {
        skipSpace(true);
        if (text[pos] === ']') {
          pos += 1;
          return values;
        }
        values.push(value());
        skipSpace(true);
        if (text[pos] === ',') {
          pos += 1;
        } else if (text[pos] !== ']') {
          fail('expected a comma or the end of an array');
        }
      }
    }
    if (c === '{') {
      pos += 1;
      const values = object();
      horizontal();
      if (text[pos] === '}') {
        pos += 1;
        return values;
      }
      while (true) {
        const parts = key();
        horizontal();
        if (text[pos++] !== '=') fail('expected =');
        assign(values, parts, value());
        horizontal();
        if (text[pos] === '}') {
          pos += 1;
          return values;
        }
        if (text[pos++] !== ',') fail('expected a comma or the end of an inline table');
      }
    }
    return fail('unsupported TOML value');
  }

  while (pos < text.length) {
    skipSpace(false);
    if (text[pos] === '\n') {
      pos += 1;
      continue;
    }
    if (pos >= text.length) break;
    let assignment = null;
    if (text[pos] === '[') {
      pos += 1;
      tablePath = key();
      if (text[pos++] !== ']') fail('invalid table header');
      const id = JSON.stringify(tablePath);
      if (seenTables.has(id)) fail('duplicate table: ' + tablePath.join('.'));
      seenTables.add(id);
      table = data;
      for (const part of tablePath) table = child(table, part);
    } else {
      const parts = key();
      horizontal();
      if (text[pos++] !== '=') fail('expected =');
      assign(table, parts, value());
      assignment = [...tablePath, ...parts];
    }
    horizontal();
    if (text[pos] === '#') {
      const end = text.indexOf('\n', pos);
      const comment = text.slice(pos + 1, end === -1 ? text.length : end).trim();
      const count = /^count\s*[:=]\s*(.*)$/.exec(comment);
      if (count) {
        if (!assignment || !/^\d+$/.test(count[1])) fail('invalid count comment');
        counts[JSON.stringify(assignment)] = parseCount(Number(count[1]), context);
      }
      pos = end === -1 ? text.length : end;
    }
    if (pos < text.length && text[pos] !== '\n') fail('unexpected content');
  }

  const entries = object();
  const allowedCountKeys = new Set();
  const addEntries = (entriesData, path) => {
    if (!isObject(entriesData)) {
      // Dotted file paths can create nested tables; reject anything that is not a flat map.
      throw new Error(context + ': per-file ignores must be a table');
    }
    for (const [file, ignores] of Object.entries(entriesData)) {
      if (Object.hasOwn(entries, file)) throw new Error(context + ': duplicate entry: ' + file);
      const countKey = JSON.stringify([...path, file]);
      allowedCountKeys.add(countKey);
      entries[file] = makeEntry('ruff', file, ignores, counts[countKey], context);
    }
  };

  const accepted = [
    ['per-file-ignores'],
    ['extend-per-file-ignores'],
    ['lint', 'per-file-ignores'],
    ['lint', 'extend-per-file-ignores'],
  ];
  let foundSections = 0;
  for (const path of accepted) {
    let current = data;
    let exists = true;
    for (const part of path) {
      if (isObject(current) && Object.hasOwn(current, part)) current = current[part];
      else {
        exists = false;
        break;
      }
    }
    if (exists) {
      foundSections += 1;
      addEntries(current, path);
    }
  }
  if (foundSections > 1) {
    throw new Error(context + ': use only one per-file ignores table');
  }
  for (const [name, item] of Object.entries(data)) {
    if (name === 'extend') {
      if (typeof item !== 'string') throw new Error(context + ': extend must be a string');
    } else if (name === 'per-file-ignores' || name === 'extend-per-file-ignores') {
      continue;
    } else if (name === 'lint' && isObject(item)) {
      for (const childName of Object.keys(item)) {
        if (childName !== 'per-file-ignores' && childName !== 'extend-per-file-ignores') {
          throw new Error(context + ': unsupported setting lint.' + childName);
        }
      }
    } else {
      throw new Error(context + ': unsupported setting ' + name);
    }
  }
  for (const countKey of Object.keys(counts)) {
    if (!allowedCountKeys.has(countKey)) throw new Error(context + ': count is not attached to an exception');
  }
  return entries;
}

function makeEntry(tool, name, ignores, count, context) {
  validateEntryName(tool, name, context);
  if (!Array.isArray(ignores) || ignores.some(rule => typeof rule !== 'string' || rule.length === 0)) {
    throw new Error(context + ': ' + name + ' must list ignored rules as non-empty strings');
  }
  if (new Set(ignores).size !== ignores.length) {
    throw new Error(context + ': duplicate ignored rule for ' + name);
  }
  return {
    count: count === undefined ? ignores.length : parseCount(count, context + ': ' + name),
    ignores: [...ignores].sort(),
  };
}

function parseMypy(text, context) {
  const entries = object();
  let sections = null;
  let current = null;

  const add = (modules, rule) => {
    for (const name of modules) {
      if (!entries[name]) entries[name] = { ignores: [] };
      if (entries[name].ignores.includes(rule)) {
        throw new Error(context + ': duplicate ignored rule for ' + name + ': ' + rule);
      }
      entries[name].ignores.push(rule);
    }
  };

  const seen = new Set();
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#') || line.startsWith(';')) {
      const count = /^[#;]\s*count\s*[:=]\s*(.*)$/.exec(line);
      if (count) {
        if (!current || sections.length !== 1) {
          throw new Error(context + ':' + (i + 1) + ': count comment requires a single-module section');
        }
        if (!/^\d+$/.test(count[1]) || current.count !== undefined) {
          throw new Error(context + ':' + (i + 1) + ': invalid or duplicate count');
        }
        current.count = parseCount(Number(count[1]), context);
      }
      continue;
    }
    const header = /^\[(.+)\]$/.exec(line);
    if (header) {
      const section = header[1].trim();
      if (!section.startsWith('mypy-')) {
        throw new Error(context + ': only [mypy-module] exception sections are allowed: ' + section);
      }
      sections = section.slice(5).split(',').map(name => name.trim());
      for (const name of sections) {
        validateEntryName('mypy', name, context);
        if (seen.has(name)) throw new Error(context + ': duplicate module: ' + name);
        seen.add(name);
        entries[name] = { ignores: [] };
      }
      current = { count: undefined };
      current.sections = sections;
      // Store the metadata object through a dedicated property below.
      for (const name of sections) entries[name].metadata = current;
      continue;
    }
    if (!current) throw new Error(context + ':' + (i + 1) + ': setting outside a module section');

    const setting = /^([A-Za-z_][A-Za-z0-9_]*)\s*[=:]\s*(.*)$/.exec(line);
    if (!setting) throw new Error(context + ':' + (i + 1) + ': invalid mypy ledger line');
    const option = setting[1];
    let content = setting[2];
    while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) {
      const next = lines[i + 1].trim();
      if (next.startsWith('#') || next.startsWith(';')) break;
      content += ',' + next;
      i += 1;
    }
    if (option === 'disable_error_code') {
      for (const code of content.split(',').map(item => item.trim()).filter(Boolean)) {
        if (!/^[A-Za-z0-9_-]+$/.test(code)) {
          throw new Error(
            context + ': invalid mypy error code: ' + code +
            '; put comments on separate lines',
          );
        }
        add(sections, code);
      }
    } else if (option === 'ignore_errors' || option === 'ignore_missing_imports') {
      if (!/^(true|false)$/i.test(content.trim())) {
        throw new Error(context + ': ' + option + ' must be True or False');
      }
      if (/^true$/i.test(content.trim())) add(sections, option + '=true');
    } else if (option === 'follow_imports') {
      const mode = content.trim().toLowerCase();
      if (!['normal', 'silent', 'skip', 'error'].includes(mode)) {
        throw new Error(context + ': invalid follow_imports value');
      }
      if (mode !== 'normal') add(sections, 'follow_imports=' + mode);
    } else {
      throw new Error(context + ': unsupported mypy exception setting: ' + option);
    }
  }

  const result = object();
  for (const [name, entry] of Object.entries(entries)) {
    result[name] = makeEntry('mypy', name, entry.ignores, entry.metadata?.count, context);
  }
  return result;
}

function parseJson(text, context) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(
      context + ': invalid JSON (' + (error instanceof Error ? error.message : String(error)) + ')',
      { cause: error },
    );
  }
}

function parseEslint(text, context) {
  const data = parseJson(text, context);
  if (!isObject(data)) throw new Error(context + ': expected an object mapping files to ignored rules');
  const entries = object();
  for (const [file, item] of Object.entries(data)) {
    if (Array.isArray(item)) {
      entries[file] = makeEntry('eslint', file, item, undefined, context);
    } else if (isObject(item)) {
      for (const key of Object.keys(item)) {
        if (key !== 'count' && key !== 'ignores') {
          throw new Error(context + ': unsupported field ' + key + ' for ' + file);
        }
      }
      entries[file] = makeEntry('eslint', file, item.ignores, item.count, context);
    } else {
      throw new Error(context + ': invalid entry for ' + file);
    }
  }
  return entries;
}

export function readLedgers(repoRoot) {
  const parsers = { ruff: parseRuff, mypy: parseMypy, eslint: parseEslint };
  const tools = object();
  for (const [tool, file] of Object.entries(LEDGER_FILES)) {
    const path = join(repoRoot, file);
    tools[tool] = existsSync(path) ? parsers[tool](readFileSync(path, 'utf8'), file) : object();
  }
  return { version: 1, tools };
}

function readLedgerBaseline(repoRoot, required = false) {
  const path = join(repoRoot, LEDGER_BASELINE);
  if (!existsSync(path)) {
    if (required) {
      throw new Error(
        'missing ' + LEDGER_BASELINE + '; create the initial baseline with --init-ledger-baseline at adoption',
      );
    }
    return { version: 1, tools: { ruff: object(), mypy: object(), eslint: object() } };
  }
  const data = parseJson(readFileSync(path, 'utf8'), LEDGER_BASELINE);
  if (!isObject(data) || data.version !== 1 || !isObject(data.tools)) {
    throw new Error(LEDGER_BASELINE + ': invalid ledger baseline');
  }
  for (const tool of Object.keys(data.tools)) {
    if (!Object.hasOwn(LEDGER_FILES, tool)) {
      throw new Error(LEDGER_BASELINE + ': unknown tool ' + tool);
    }
  }
  const tools = object();
  for (const tool of Object.keys(LEDGER_FILES)) {
    tools[tool] = object();
    const entries = Object.hasOwn(data.tools, tool) ? data.tools[tool] : {};
    if (!isObject(entries)) throw new Error(LEDGER_BASELINE + ': invalid entries for ' + tool);
    for (const [name, entry] of Object.entries(entries)) {
      if (!isObject(entry) || entry.count === undefined) {
        throw new Error(LEDGER_BASELINE + ': invalid entry ' + tool + ':' + name);
      }
      tools[tool][name] = makeEntry(tool, name, entry.ignores, entry.count, LEDGER_BASELINE);
    }
  }
  return { version: 1, tools };
}

export function compareLedgers(baseline, current) {
  const failures = [];
  const reductions = [];
  for (const tool of Object.keys(LEDGER_FILES)) {
    const before = baseline.tools[tool];
    const after = current.tools[tool];
    for (const [name, entry] of Object.entries(after)) {
      const label = tool + ':' + name;
      if (!Object.hasOwn(before, name)) {
        failures.push(label + ': new ledger entry');
        continue;
      }
      const previous = before[name];
      let grew = false;
      if (entry.count > previous.count) {
        failures.push(label + ': count grew from ' + previous.count + ' to ' + entry.count);
        grew = true;
      }
      const added = entry.ignores.filter(rule => !previous.ignores.includes(rule));
      if (added.length > 0) {
        failures.push(label + ': new ignored rules: ' + added.join(', '));
        grew = true;
      }
      if (!grew && (entry.count < previous.count || entry.ignores.length < previous.ignores.length)) {
        reductions.push(label + ': shrunk');
      }
    }
    for (const name of Object.keys(before)) {
      if (!Object.hasOwn(after, name)) reductions.push(tool + ':' + name + ': removed');
    }
  }
  return { ok: failures.length === 0, failures, reductions };
}

function ledgerRepoRoot(root, explicit) {
  if (explicit) return explicit;
  let dir = resolve(root);
  while (true) {
    if (existsSync(join(dir, '.git'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return basename(root) === 'standards' ? dirname(resolve(root)) : resolve(root);
}

function canonicalLedger(data) {
  const tools = object();
  for (const tool of Object.keys(LEDGER_FILES)) {
    tools[tool] = object();
    for (const name of Object.keys(data.tools[tool]).sort()) {
      tools[tool][name] = data.tools[tool][name];
    }
  }
  return JSON.stringify({ version: 1, tools }, null, 2) + '\n';
}

function existingLedgerTarget(repoRoot, tool, name) {
  const candidates =
    tool === 'mypy'
      ? ['', 'src/'].flatMap(prefix => {
          const path = prefix + name.split('.').join('/');
          return [
            path + '.py',
            path + '.pyi',
            path + '/__init__.py',
            path + '/__init__.pyi',
          ];
        })
      : [name];
  return candidates.some(path => {
    const full = join(repoRoot, path);
    return existsSync(full) && statSync(full).isFile();
  });
}

export function checkLedgers({
  repoRoot,
  updateLedgerBaseline = false,
  initLedgerBaseline = false,
  log = console.log,
  error = console.error,
}) {
  const current = readLedgers(repoRoot);
  const baselinePath = join(repoRoot, LEDGER_BASELINE);

  if (initLedgerBaseline) {
    if (existsSync(baselinePath)) {
      throw new Error(
        LEDGER_BASELINE + ' already exists; use --update-ledger-baseline, which only allows shrinking',
      );
    }
    for (const [tool, entries] of Object.entries(current.tools)) {
      for (const name of Object.keys(entries)) {
        if (!existingLedgerTarget(repoRoot, tool, name)) {
          throw new Error(tool + ':' + name + ': file or module does not exist at adoption');
        }
      }
    }
    writeFileSync(baselinePath, canonicalLedger(current), { flag: 'wx' });
    log('standards: created initial ledger baseline ' + LEDGER_BASELINE);
    return 0;
  }

  const baseline = readLedgerBaseline(repoRoot, updateLedgerBaseline);
  const result = compareLedgers(baseline, current);
  if (!result.ok) {
    error('standards: legacy exception ledger check FAILED:');
    for (const failure of result.failures) error('  - ' + failure);
    return 1;
  }
  if (updateLedgerBaseline) {
    writeFileSync(baselinePath, canonicalLedger(current));
    log('standards: updated ledger baseline ' + LEDGER_BASELINE);
  } else if (result.reductions.length > 0) {
    log(
      'standards: legacy exception ledger shrunk (' + result.reductions.join('; ') +
      '); refresh the baseline with --update-ledger-baseline and commit it',
    );
  }
  return 0;
}


const DEFAULT_VENDORED_TEST_DIRS = [
  'standards',
  'fleet/standards',
  'vendor/fleet-infra/standards',
  'fleet/release',
  'vendor/fleet-infra/release',
  'release',
  'fleet/packaging',
  'vendor/fleet-infra/packaging',
  'packaging',
];

export function discoverVendoredTestFiles({ repoRoot = process.cwd(), standardsRoot = null, dirs = [] } = {}) {
  const explicit = Array.isArray(dirs) && dirs.length > 0;
  const candidateDirs = [];
  const seenDirs = new Set();
  const addDir = dirPath => {
    const resolved = resolve(dirPath);
    if (!seenDirs.has(resolved)) {
      seenDirs.add(resolved);
      candidateDirs.push(resolved);
    }
  };

  if (explicit) {
    for (const dir of dirs) addDir(dir);
  } else {
    if (standardsRoot) addDir(standardsRoot);
    for (const rel of DEFAULT_VENDORED_TEST_DIRS) addDir(join(repoRoot, rel));
  }

  const files = [];
  const seenFiles = new Set();
  for (const dir of candidateDirs) {
    if (!existsSync(dir) || !statSync(dir).isDirectory()) {
      if (explicit) {
        throw new Error(`vendored test directory not found: ${dir}`);
      }
      continue;
    }
    const entries = readdirSync(dir, { withFileTypes: true })
      .filter(entry => entry.isFile() && entry.name.endsWith('.test.mjs'))
      .map(entry => entry.name)
      .sort();
    for (const name of entries) {
      const full = resolve(dir, name);
      if (!seenFiles.has(full)) {
        seenFiles.add(full);
        files.push(full);
      }
    }
  }
  return files;
}

export function runVendoredTests({
  repoRoot = process.cwd(),
  standardsRoot = null,
  dirs = [],
  profile = null,
  exec = spawnSync,
  log = console.log,
  error = console.error,
  writeStdout = null,
  writeStderr = null,
} = {}) {
  const files = discoverVendoredTestFiles({ repoRoot, standardsRoot, dirs });
  if (files.length === 0) {
    error('standards: no vendored *.test.mjs files found to run');
    return 1;
  }
  const childEnv = { ...process.env };
  delete childEnv.NODE_TEST_CONTEXT;
  if (profile) childEnv.STANDARDS_TEST_PROFILE = profile;
  const res = exec(process.execPath, ['--test', ...files], {
    cwd: repoRoot,
    env: childEnv,
    encoding: 'utf8',
    stdio: 'pipe',
  });
  if (res.stdout) { if (writeStdout) writeStdout(res.stdout); else process.stdout.write(res.stdout); }
  if (res.stderr) { if (writeStderr) writeStderr(res.stderr); else process.stderr.write(res.stderr); }
  if (res.status !== 0) {
    error(`standards: vendored tests FAILED (exit ${res.status ?? 1})`);
    return res.status || 1;
  }
  log(`standards: vendored tests OK (${files.length} test file${files.length === 1 ? '' : 's'} passed)`);
  return 0;
}

export function parseArgs(argv) {
  const opts = {
    root: process.cwd(),
    manifestPath: null,
    profile: null,
    repoRoot: null,
    update: false,
    updateLedgerBaseline: false,
    initLedgerBaseline: false,
    runVendoredTests: false,
    vendoredTestDirs: [],
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--update') {
      opts.update = true;
    } else if (arg === '--update-ledger-baseline') {
      opts.updateLedgerBaseline = true;
    } else if (arg === '--init-ledger-baseline') {
      opts.initLedgerBaseline = true;
    } else if (arg === '--run-vendored-tests') {
      opts.runVendoredTests = true;
      while (i + 1 < argv.length && !argv[i + 1].startsWith('-')) {
        opts.vendoredTestDirs.push(resolve(argv[++i]));
      }
    } else if (arg === '--repo-root') {
      const next = argv[++i];
      if (!next) throw new Error('--repo-root requires a directory');
      opts.repoRoot = resolve(next);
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
  if (Number(opts.update) + Number(opts.updateLedgerBaseline) + Number(opts.initLedgerBaseline) > 1) {
    throw new Error('choose only one of --update, --update-ledger-baseline, or --init-ledger-baseline');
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
  const resolvedRepoRoot = ledgerRepoRoot(opts.root, opts.repoRoot);
  const ledgerStatus = checkLedgers({
    repoRoot: resolvedRepoRoot,
    updateLedgerBaseline: opts.updateLedgerBaseline,
    initLedgerBaseline: opts.initLedgerBaseline,
  });
  if (ledgerStatus !== 0) return ledgerStatus;
  console.log(`standards: OK (${result.checked.length} baseline files verified)`);
  if (opts.runVendoredTests) {
    return runVendoredTests({
      repoRoot: resolvedRepoRoot,
      standardsRoot: opts.root,
      dirs: opts.vendoredTestDirs,
      profile: opts.profile,
    });
  }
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
