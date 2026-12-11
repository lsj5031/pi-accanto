#requires -Version 5.1
<#
.SYNOPSIS
  Installs or updates the Pi Accanto Chrome extension from GitHub Releases.

.DESCRIPTION
  Downloads the extension ZIP and SHA256SUMS for a release, verifies the
  checksum, extracts the extension into a permanent folder, keeps the
  previous folder as "<folder>.backup", and opens chrome://extensions.

  Chrome does not allow a script to click "Load unpacked" for you. After
  this script finishes:
    * First install: turn on Developer mode, choose Load unpacked, and
      select the folder printed below.
    * Update: choose Reload on the existing Pi Accanto card, then refresh
      your webpages.

.PARAMETER Version
  Release tag to install, for example v0.5.1. Defaults to the latest release.

.PARAMETER InstallDir
  Permanent folder that contains manifest.json after installation.
  Defaults to %LOCALAPPDATA%\PiAccanto\extension.

.PARAMETER CheckOnly
  Only report the installed and latest versions; download nothing.

.PARAMETER NoOpen
  Do not open Chrome or Explorer when finished.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\install-pi-accanto.ps1

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\install-pi-accanto.ps1 -CheckOnly
#>
[CmdletBinding()]
param(
    [string]$Version = '',
    [string]$InstallDir = '',
    [switch]$CheckOnly,
    [switch]$NoOpen
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$Repo = 'lsj5031/pi-accanto'
$ApiBase = "https://api.github.com/repos/$Repo"
$Headers = @{
    'User-Agent' = 'PiAccanto-Installer'
    'Accept'     = 'application/vnd.github+json'
}

if (-not $InstallDir) {
    $InstallDir = Join-Path $env:LOCALAPPDATA 'PiAccanto\extension'
}
$InstallDir = [IO.Path]::GetFullPath($InstallDir)
$ParentDir = Split-Path -Parent $InstallDir
$BackupDir = "$InstallDir.backup"
$StatePath = "$InstallDir.install.json"

function Get-Release {
    param([string]$RequestedVersion)
    if ($RequestedVersion) {
        $releaseTag = $RequestedVersion.Trim()
        if (-not $releaseTag.StartsWith('v')) { $releaseTag = "v$releaseTag" }
        if ($releaseTag -notmatch '^v\d+\.\d+\.\d+$') {
            throw "Invalid version '$RequestedVersion'. Use a release tag such as v0.5.1."
        }
        return Invoke-RestMethod -Uri "$ApiBase/releases/tags/$releaseTag" -Headers $Headers
    }
    return Invoke-RestMethod -Uri "$ApiBase/releases/latest" -Headers $Headers
}

function Get-InstalledVersion {
    $manifestPath = Join-Path $InstallDir 'manifest.json'
    if (Test-Path -LiteralPath $manifestPath) {
        return (Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json).version
    }
    return $null
}

function Get-Asset {
    param($Release, [string]$Name)
    $asset = $Release.assets | Where-Object { $_.name -eq $Name } | Select-Object -First 1
    if (-not $asset) { throw "Release $($Release.tag_name) has no asset named $Name." }
    return $asset
}

$release = Get-Release -RequestedVersion $Version
$tag = [string]$release.tag_name
$expectedVersion = $tag.TrimStart('v')
$installedVersion = Get-InstalledVersion

Write-Host "Pi Accanto installer"
Write-Host "  Latest release : $tag"
if ($installedVersion) {
    Write-Host "  Installed here : $installedVersion ($InstallDir)"
} else {
    Write-Host "  Installed here : not installed ($InstallDir)"
}

if ($CheckOnly) {
    if ($installedVersion -eq $expectedVersion) {
        Write-Host "Status: this folder is already at $tag. Nothing was downloaded."
    } else {
        Write-Host "Status: run this installer without -CheckOnly to install $tag."
    }
    return
}

$zipAsset = $release.assets |
    Where-Object { $_.name -match '^pi-accanto-\d+\.\d+\.\d+\.zip$' } |
    Select-Object -First 1
if (-not $zipAsset) { throw "Release $tag has no pi-accanto-<version>.zip asset." }
$sumsAsset = Get-Asset -Release $release -Name 'SHA256SUMS'

$workDir = Join-Path ([IO.Path]::GetTempPath()) ("pi-accanto-install-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $workDir | Out-Null
$stagingDir = Join-Path $ParentDir (".extension-staging-" + [guid]::NewGuid().ToString('N'))
$movedCurrentAside = $false

try {
    $zipPath = Join-Path $workDir ([string]$zipAsset.name)
    $sumsPath = Join-Path $workDir 'SHA256SUMS'

    Write-Host "Downloading $($zipAsset.name) ..."
    Invoke-WebRequest -UseBasicParsing -Uri ([string]$zipAsset.browser_download_url) -OutFile $zipPath
    Invoke-WebRequest -UseBasicParsing -Uri ([string]$sumsAsset.browser_download_url) -OutFile $sumsPath

    $sumsLine = Get-Content -LiteralPath $sumsPath |
        Where-Object { $_.Trim() -match ('\*' + [regex]::Escape([string]$zipAsset.name) + '$') -or $_.Trim() -match ('\s' + [regex]::Escape([string]$zipAsset.name) + '$') } |
        Select-Object -First 1
    if (-not $sumsLine) { throw "SHA256SUMS does not contain an entry for $($zipAsset.name)." }
    $expectedHash = ($sumsLine.Trim() -split '\s+')[0].ToLowerInvariant()
    $actualHash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualHash -ne $expectedHash) {
        throw "Checksum mismatch: SHA256SUMS says $expectedHash but the download hashes to $actualHash. Nothing was installed."
    }
    Write-Host "Checksum verified."

    New-Item -ItemType Directory -Path $ParentDir -Force | Out-Null
    New-Item -ItemType Directory -Path $stagingDir | Out-Null
    Expand-Archive -LiteralPath $zipPath -DestinationPath $stagingDir

    $stagingManifest = Join-Path $stagingDir 'manifest.json'
    if (-not (Test-Path -LiteralPath $stagingManifest)) {
        throw "The downloaded ZIP did not contain manifest.json at its root."
    }
    $stagedVersion = (Get-Content -LiteralPath $stagingManifest -Raw | ConvertFrom-Json).version
    if ($stagedVersion -ne $expectedVersion) {
        throw "Downloaded manifest version $stagedVersion does not match release $tag."
    }

    if (Test-Path -LiteralPath $BackupDir) {
        Remove-Item -LiteralPath $BackupDir -Recurse -Force
    }
    if (Test-Path -LiteralPath $InstallDir) {
        Move-Item -LiteralPath $InstallDir -Destination $BackupDir
        $movedCurrentAside = $true
    }

    try {
        Move-Item -LiteralPath $stagingDir -Destination $InstallDir
    }
    catch {
        if ($movedCurrentAside -and -not (Test-Path -LiteralPath $InstallDir) -and (Test-Path -LiteralPath $BackupDir)) {
            Move-Item -LiteralPath $BackupDir -Destination $InstallDir
            $movedCurrentAside = $false
        }
        throw "Could not move the staged extension into place. If Chrome is running, close it and run this installer again. $($_.Exception.Message)"
    }
    $movedCurrentAside = $false

    $state = [ordered]@{
        version     = $expectedVersion
        tag         = $tag
        sha256      = $actualHash
        installDir  = $InstallDir
        backupDir   = if (Test-Path -LiteralPath $BackupDir) { $BackupDir } else { $null }
        installedAt = (Get-Date).ToUniversalTime().ToString('o')
    }
    $state | ConvertTo-Json | Set-Content -LiteralPath $StatePath -Encoding UTF8

    Write-Host ""
    Write-Host "Installed Pi Accanto $tag in:"
    Write-Host "  $InstallDir"
    if (Test-Path -LiteralPath $BackupDir) {
        Write-Host "Previous version kept at:"
        Write-Host "  $BackupDir"
    }
    Write-Host ""
    Write-Host "Next steps in Chrome:"
    Write-Host "  1. chrome://extensions is opening (enable Developer mode on first install)."
    if ($installedVersion) {
        Write-Host "  2. Click Reload on the Pi Accanto card, then refresh your webpages."
    } else {
        Write-Host "  2. Click Load unpacked and select the folder above."
    }
    Write-Host "  3. Open a normal webpage and click Pi Accanto."

    if (-not $NoOpen) {
        $chromeCandidates = @(
            (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe'),
            (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe')
        )
        if (${env:ProgramFiles(x86)}) {
            $chromeCandidates += Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'
        }
        $chromePath = $chromeCandidates |
            Where-Object { $_ -and (Test-Path -LiteralPath $_) } |
            Select-Object -First 1

        if (-not $chromePath) {
            $appPath = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe' -ErrorAction SilentlyContinue
            if ($appPath -and $appPath.'(default)') { $chromePath = [string]$appPath.'(default)' }
        }

        if ($chromePath) {
            Start-Process -FilePath $chromePath -ArgumentList 'chrome://extensions/'
        } else {
            Write-Host "Chrome was not found automatically; open chrome://extensions manually."
        }
        Start-Process -FilePath 'explorer.exe' -ArgumentList "`"$InstallDir`""
    }
}
finally {
    if (Test-Path -LiteralPath $stagingDir) {
        Remove-Item -LiteralPath $stagingDir -Recurse -Force -ErrorAction SilentlyContinue
    }
    Remove-Item -LiteralPath $workDir -Recurse -Force -ErrorAction SilentlyContinue
}