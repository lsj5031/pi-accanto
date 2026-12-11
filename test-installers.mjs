import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const ps1Path = resolve('scripts/install-pi-accanto.ps1');
const shPath = resolve('scripts/install-pi-accanto.sh');
const ps1 = await readFile(ps1Path, 'utf8');
const sh = await readFile(shPath, 'utf8');

function missing(command, result) {
  return result.error && result.error.code === 'ENOENT';
}

test('installers verify checksums and never pipe remote code into a shell', () => {
  for (const [name, source] of [['powershell', ps1], ['shell', sh]]) {
    assert.match(source, /SHA256SUMS/, name + ' reads SHA256SUMS');
    assert.match(source, /chrome:\/\/extensions/, name + ' opens chrome://extensions');
    assert.match(source, /\.backup/, name + ' keeps a backup folder');
    assert.doesNotMatch(source, /Invoke-Expression|\biex\b|\beval\b/, name + ' must not evaluate downloaded code');
  }
  assert.match(ps1, /Get-FileHash/, 'powershell installer verifies the ZIP hash');
  assert.match(ps1, /Checksum mismatch/, 'powershell installer fails closed on mismatch');
  assert.match(sh, /checksum mismatch/, 'shell installer fails closed on mismatch');
  assert.doesNotMatch(sh, /\|\s*(sh|bash)\b/, 'shell installer must not be piped into a shell');
  assert.match(sh, /^#!\/bin\/sh$/m, 'shell installer has a sh shebang');
});

test('shell installer parses and dry-runs without network', async t => {
  const syntax = spawnSync('sh', ['-n', shPath], { encoding: 'utf8' });
  if (missing('sh', syntax)) { t.skip('sh unavailable'); return; }
  assert.equal(syntax.status, 0, syntax.stderr);
  const root = await mkdtemp(resolve(tmpdir(), 'accanto-installer-'));
  try {
    const installDir = resolve(root, 'extension');
    const dry = spawnSync('sh', [shPath, '--version', 'v0.5.1', '--dry-run', '--install-dir', installDir], { encoding: 'utf8' });
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /releases\/download\/v0\.5\.1\/pi-accanto-0\.5\.1\.zip/);
    assert.match(dry.stdout, /Dry run; nothing will be downloaded/);
    assert.match(dry.stdout, /extension\.backup/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('powershell installer parses when PowerShell is available', t => {
  const command = process.platform === 'win32' ? 'powershell' : 'pwsh';
  const script = "$errs = $null; [void][System.Management.Automation.Language.Parser]::ParseFile($env:ACCANTO_INSTALLER_PS1, [ref]$null, [ref]$errs); if ($errs) { $errs | ForEach-Object { $_.Message }; exit 1 }";
  const result = spawnSync(command, ['-NoProfile', '-Command', script], { encoding: 'utf8', env: { ...process.env, ACCANTO_INSTALLER_PS1: ps1Path } });
  if (missing(command, result)) { t.skip(command + ' unavailable'); return; }
  assert.equal(result.status, 0, result.stdout + result.stderr);
});