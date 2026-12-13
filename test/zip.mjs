import { execFileSync } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

// ZIP inspection without POSIX-only tools: Windows drives .NET through
// PowerShell, everywhere else uses the standard unzip CLI.
const powershell = (command, env) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command],
  { encoding: 'utf8', timeout: 30000, env: { ...process.env, ...env } });

export function entries(archive) {
  const listed = process.platform === 'win32'
    ? powershell('Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::OpenRead($env:ACCANTO_ARCHIVE).Entries | ForEach-Object { $_.FullName }', { ACCANTO_ARCHIVE: archive })
    : execFileSync('unzip', ['-Z1', archive], { encoding: 'utf8', timeout: 20000 });
  return listed.split(/\r?\n/).filter(Boolean);
}

export function extract(archive, destination) {
  if (process.platform === 'win32') {
    // Expand-Archive resolves a PowerShell 7 module under Windows PowerShell 5.1 and
    // calls a .NET overload 5.1 lacks, so use the 2-argument .NET API directly.
    powershell('if (Test-Path -LiteralPath $env:ACCANTO_EXTRACT) { Remove-Item -LiteralPath $env:ACCANTO_EXTRACT -Recurse -Force }; Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory($env:ACCANTO_ARCHIVE, $env:ACCANTO_EXTRACT)',
      { ACCANTO_ARCHIVE: archive, ACCANTO_EXTRACT: destination });
  } else execFileSync('unzip', ['-q', archive, '-d', destination]);
}

export async function extracted(archive) {
  const destination = await mkdtemp(resolve(tmpdir(), 'accanto-zip-'));
  extract(archive, destination);
  return destination;
}
