import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { LEDGER_BASELINE, readLedgers, selectFiles } from './check.mjs';

const STANDARDS_DIR = dirname(fileURLToPath(import.meta.url));
function detectProfile(manifest) {
  if (process.env.STANDARDS_TEST_PROFILE) return process.env.STANDARDS_TEST_PROFILE;
  if (Object.keys(manifest.files).every(f => existsSync(join(STANDARDS_DIR, f)))) return null;
  for (const [name, files] of Object.entries(manifest.profiles || {})) {
    if (files.every(f => existsSync(join(STANDARDS_DIR, f)))) return name;
  }
  return null;
}

describe('standards legacy exception ledgers', () => {
  let repo;
  let activeProfile = null;
  let state;

  function write(path, content) {
    const full = join(repo, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }

  function save() {
    let ruff = 'extend = "standards/ruff.baseline.toml"\n\n[lint.per-file-ignores]\n';
    let mypy = '';
    const eslint = {};
    for (const [name, entry] of Object.entries(state.ruff)) {
      ruff += JSON.stringify(name) + ' = ' + JSON.stringify(entry.ignores);
      if (entry.count !== undefined) ruff += ' # count: ' + entry.count;
      ruff += '\n';
    }
    for (const [name, entry] of Object.entries(state.mypy)) {
      mypy += '[mypy-' + name + ']\n';
      if (entry.ignores.length) mypy += 'disable_error_code = ' + entry.ignores.join(', ') + '\n';
      if (entry.count !== undefined) mypy += '# count: ' + entry.count + '\n';
      mypy += '\n';
    }
    Object.assign(eslint, state.eslint);
    write('ruff.factory.toml', ruff);
    write('mypy-exceptions.ini', mypy);
    write('eslint-exceptions.json', JSON.stringify(eslint, null, 2));
  }

  function cli(...args) {
    return spawnSync(
      process.execPath,
      [join(STANDARDS_DIR, 'check.mjs'), '--root', 'standards', '--manifest', 'standards/manifest.json', ...(activeProfile ? ['--profile', activeProfile] : []), ...args],
      { cwd: repo, encoding: 'utf8' },
    );
  }

  function baseline() {
    return readFileSync(join(repo, LEDGER_BASELINE), 'utf8');
  }

  const names = { ruff: 'pkg/legacy.py', mypy: 'pkg.legacy', eslint: 'src/legacy.js' };

  function initialEntries() {
    return {
      ruff: {
        'pkg/legacy.py': { count: 3, ignores: ['F401', 'F841'] },
        'pkg/second.py': { ignores: ['E722'] },
      },
      mypy: {
        'pkg.legacy': { count: 3, ignores: ['attr-defined', 'union-attr'] },
        'pkg.second': { ignores: ['arg-type'] },
      },
      eslint: {
        'src/legacy.js': { count: 3, ignores: ['no-console', 'no-unused-vars'] },
        'src/second.js': ['eqeqeq'],
      },
    };
  }

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'standards-ledger-'));
    mkdirSync(join(repo, 'standards'));
    const manifest = JSON.parse(readFileSync(join(STANDARDS_DIR, 'manifest.json'), 'utf8'));
    activeProfile = detectProfile(manifest);
    copyFileSync(join(STANDARDS_DIR, 'manifest.json'), join(repo, 'standards/manifest.json'));
    for (const file of selectFiles(manifest, activeProfile)) {
      copyFileSync(join(STANDARDS_DIR, file), join(repo, 'standards', file));
    }
    for (const file of [
      'pkg/legacy.py', 'pkg/second.py', 'pkg/new.py',
      'src/legacy.js', 'src/second.js', 'src/new.js',
    ]) write(file, '');
    state = initialEntries();
    save();
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  function init() {
    const result = cli('--init-ledger-baseline');
    assert.equal(result.status, 0, result.stderr);
  }

  it('records initial counts and ignores and passes when the ledger is unchanged', () => {
    init();
    const data = JSON.parse(baseline());
    assert.deepEqual(data.tools.ruff['pkg/legacy.py'], {
      count: 3,
      ignores: ['F401', 'F841'],
    });
    assert.deepEqual(data.tools.mypy['pkg.legacy'], {
      count: 3,
      ignores: ['attr-defined', 'union-attr'],
    });
    assert.deepEqual(data.tools.eslint['src/second.js'], { count: 1, ignores: ['eqeqeq'] });
    const result = cli('--profile', activeProfile || 'python');
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stdout, /refresh the baseline/);

    const before = baseline();
    const again = cli('--init-ledger-baseline');
    assert.equal(again.status, 1);
    assert.match(again.stderr, /already exists/);
    assert.equal(baseline(), before);
  });

  for (const tool of ['ruff', 'mypy', 'eslint']) {
    it('fails when a ' + tool + ' ledger count or rule set grows', () => {
      init();
      const before = baseline();
      state = initialEntries();
      state[tool][names[tool]].count = 4;
      save();
      let result = cli();
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes(tool + ':' + names[tool] + ': count grew from 3 to 4'));

      state = initialEntries();
      state[tool][names[tool]].count = 3;
      state[tool][names[tool]].ignores[0] = 'new-rule';
      save();
      result = cli();
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes('new ignored rules: new-rule'));

      state[tool][names[tool]].ignores.push('another-rule');
      save();
      result = cli('--update-ledger-baseline');
      assert.equal(result.status, 1);
      assert.equal(baseline(), before);
    });

    it('fails when a ' + tool + ' ledger gains a new entry', () => {
      init();
      const before = baseline();
      const added = { ruff: 'pkg/new.py', mypy: 'pkg.new', eslint: 'src/new.js' }[tool];
      state[tool][added] = tool === 'eslint' ? ['eqeqeq'] : { ignores: ['E722'] };
      save();
      for (const args of [[], ['--update-ledger-baseline']]) {
        const result = cli(...args);
        assert.equal(result.status, 1);
        assert.ok(result.stderr.includes(tool + ':' + added + ': new ledger entry'), result.stderr);
      }
      assert.equal(baseline(), before);
    });

    it('passes when a ' + tool + ' ledger shrinks or removes entries and refreshes downward', () => {
      init();
      const before = JSON.parse(baseline());
      state = JSON.parse(JSON.stringify(before.tools));
      state[tool][names[tool]].count = 1;
      state[tool][names[tool]].ignores.pop();
      const second = { ruff: 'pkg/second.py', mypy: 'pkg.second', eslint: 'src/second.js' }[tool];
      Reflect.deleteProperty(state[tool], second);
      save();

      const result = cli();
      assert.equal(result.status, 0, result.stderr);
      assert.ok(result.stdout.includes(tool + ':' + names[tool] + ': shrunk'));
      assert.ok(result.stdout.includes(tool + ':' + second + ': removed'));
      assert.match(result.stdout, /refresh the baseline with --update-ledger-baseline/);
      assert.deepEqual(JSON.parse(baseline()), before);

      const updated = cli('--update-ledger-baseline');
      assert.equal(updated.status, 0, updated.stderr);
      assert.deepEqual(JSON.parse(baseline()).tools[tool], {
        [names[tool]]: {
          count: 1,
          ignores: state[tool][names[tool]].ignores.slice().sort(),
        },
      });

      state[tool][second] = before.tools[tool][second];
      save();
      const restored = cli();
      assert.equal(restored.status, 1);
      assert.match(restored.stderr, /new ledger entry/);
    });
  }

  it('fails closed for ledgers without a baseline and handles fully removed ledgers', () => {
    let result = cli();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /new ledger entry/);
    result = cli('--update-ledger-baseline');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /missing .standards-ledger-baseline.json/);

    init();
    for (const file of ['ruff.factory.toml', 'mypy-exceptions.ini', 'eslint-exceptions.json']) {
      unlinkSync(join(repo, file));
    }
    result = cli();
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /refresh the baseline/);
    assert.equal(cli('--update-ledger-baseline').status, 0);
    unlinkSync(join(repo, LEDGER_BASELINE));
    assert.equal(cli().status, 0);
  });

  it('parses multiline Ruff, inline tables, and mypy module settings', () => {
    write('ruff.factory.toml', [
      '[lint.per-file-ignores]',
      '"pkg/legacy.py" = [',
      '  "F401", # unused import',
      "  'F841',",
      '] # count: 2',
      '',
    ].join('\n'));
    write('mypy-exceptions.ini', [
      '# legacy modules',
      '[mypy-pkg.legacy]',
      'disable_error_code = attr-defined,',
      '    union-attr',
      'ignore_errors = True',
      'ignore_missing_imports = False',
      'follow_imports = skip',
      '',
      '[mypy-pkg.second, pkg.new]',
      'ignore_errors = False',
      'follow_imports = normal',
      '',
    ].join('\n'));
    let data = readLedgers(repo);
    assert.deepEqual(data.tools.ruff['pkg/legacy.py'], { count: 2, ignores: ['F401', 'F841'] });
    assert.deepEqual(data.tools.mypy['pkg.legacy'].ignores, [
      'attr-defined', 'follow_imports=skip', 'ignore_errors=true', 'union-attr',
    ]);
    assert.deepEqual(data.tools.mypy['pkg.new'], { count: 0, ignores: [] });

    write('ruff.factory.toml', '[per-file-ignores]\n"pkg/legacy.py" = ["F\\u0034\\u0030\\u0031", "a\\"b", "\\\\c"]\n');
    data = readLedgers(repo);
    assert.equal(data.tools.ruff['pkg/legacy.py'].ignores.length, 3);
    write('ruff.factory.toml', '[lint.extend-per-file-ignores]\n');
    assert.deepEqual({ ...readLedgers(repo).tools.ruff }, {});
  });

  it('rejects global exceptions, globs, malformed ledgers, and files absent at adoption', () => {
    const cases = [
      ['ruff.factory.toml', '[lint]\nignore = ["F401"]\n'],
      ['ruff.factory.toml', 'exclude = ["pkg"]\n'],
      ['ruff.factory.toml', '[per-file-ignores]\n"pkg/*" = ["F401"]\n'],
      ['ruff.factory.toml', '[per-file-ignores]\n"pkg/legacy.py" = ["F401"\n'],
      ['ruff.factory.toml', '[per-file-ignores]\n"pkg/legacy.py" = ["F401"]\n"pkg/legacy.py" = []\n'],
      ['ruff.factory.toml', '[per-file-ignores]\n"pkg/legacy.py" = ["F401", "F401"]\n'],
      ['ruff.factory.toml', '[per-file-ignores]\n"pkg/legacy.py" = []\n[extend-per-file-ignores]\n'],
      ['ruff.factory.toml', 'extend = 3\n'],
      ['ruff.factory.toml', '# count: 1\n"unterminated'],
      ['mypy-exceptions.ini', '[mypy]\nignore_errors = True\n'],
      ['mypy-exceptions.ini', '[mypy-pkg.*]\nignore_errors = True\n'],
      ['mypy-exceptions.ini', '[mypy-pkg.legacy]\nignore_errors = maybe\n'],
      ['mypy-exceptions.ini', '[mypy-pkg.legacy]\nstrict = False\n'],
      ['mypy-exceptions.ini', '[mypy-pkg.legacy]\ndisable_error_code = attr-defined # comment\n'],
      ['mypy-exceptions.ini', '[mypy-pkg.legacy]\ndisable_error_code = attr-defined,\n    union-attr ; comment\n'],
      ['mypy-exceptions.ini', '[mypy-pkg.legacy]\n[mypy-pkg.legacy]\n'],
      ['eslint-exceptions.json', '{bad'],
      ['eslint-exceptions.json', '[]'],
      ['eslint-exceptions.json', '{"src/legacy.js": 3}'],
      ['eslint-exceptions.json', '{"src/legacy.js": {"ignores": [], "count": -1}}'],
      ['eslint-exceptions.json', '{"src/legacy.js": {"ignores": [], "unknown": 1}}'],
      ['eslint-exceptions.json', '{"../outside.js": []}'],
    ];
    for (const [file, content] of cases) {
      state = initialEntries();
      save();
      write(file, content);
      const result = cli('--init-ledger-baseline');
      assert.equal(result.status, 1, file + ': ' + content);
    }

    state = initialEntries();
    state.eslint['src/missing.js'] = ['eqeqeq'];
    save();
    const missing = cli('--init-ledger-baseline');
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /does not exist at adoption/);

    state = initialEntries();
    save();
    for (const content of [
      '[]',
      '{"version":1,"tools":{"other":{}}}',
      '{"version":1,"tools":{"ruff":[]}}',
      '{"version":1,"tools":{"ruff":{"pkg/legacy.py":{}}}}',
    ]) {
      write(LEDGER_BASELINE, content);
      assert.equal(cli().status, 1, content);
    }
    assert.equal(cli('--update', '--update-ledger-baseline').status, 1);
  });

  it('supports an explicit repository root and git-root discovery', () => {
    mkdirSync(join(repo, '.git'));
    init();
    let result = cli('--repo-root', repo);
    assert.equal(result.status, 0, result.stderr);
    result = spawnSync(
      process.execPath,
      [join(STANDARDS_DIR, 'check.mjs'), ...(activeProfile ? ['--profile', activeProfile] : [])],
      { cwd: join(repo, 'standards'), encoding: 'utf8' },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(cli('--repo-root').status, 1);
    state.ruff['pkg/new.py'] = { ignores: ['F401'] };
    save();
    result = spawnSync(process.execPath, [join(STANDARDS_DIR, 'check.mjs'), ...(activeProfile ? ['--profile', activeProfile] : [])], {
      cwd: join(repo, 'standards'),
      encoding: 'utf8',
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /ruff:pkg\/new.py: new ledger entry/);
  });
});

