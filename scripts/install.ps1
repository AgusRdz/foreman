# Installs the latest foreman release in %USERPROFILE%\.foreman\bin on Windows, after checking its SHA-256. No Node
# needed.
#   irm https://raw.githubusercontent.com/AgusRdz/foreman/main/scripts/install.ps1 | iex
# Once installed, `foreman update` replaces it with newer releases. Set FOREMAN_NO_OPEN=1 to leave the browser closed.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$Repo = 'AgusRdz/foreman'
$Dir = Join-Path $env:USERPROFILE '.foreman\bin'
$Exe = Join-Path $Dir 'foreman.exe'
$Url = 'http://127.0.0.1:7430'

if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64' -and $env:PROCESSOR_ARCHITEW6432 -ne 'AMD64') {
  Write-Error "foreman: there is a Windows release for x64 only, not $env:PROCESSOR_ARCHITECTURE."
}
if (Test-Path $Exe) {
  Write-Host "foreman $(& $Exe version) is already installed in $Dir. Run: $Exe update"
  return
}

$name = 'foreman-win32-x64.tar.gz'
$base = "https://github.com/$Repo/releases/latest/download"
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("foreman-" + [Guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
  Write-Host "Downloading $name..."
  # Invoke-WebRequest does not mark the files as downloaded from the internet, so SmartScreen does not ask about them.
  Invoke-WebRequest -UseBasicParsing -Uri "$base/$name" -OutFile (Join-Path $tmp $name)
  Invoke-WebRequest -UseBasicParsing -Uri "$base/SHA256SUMS" -OutFile (Join-Path $tmp 'SHA256SUMS')
  $expected = (Get-Content (Join-Path $tmp 'SHA256SUMS') | Where-Object { $_ -match "^([0-9a-f]{64})\s+\*?$([regex]::Escape($name))$" } | ForEach-Object { $Matches[1] }) | Select-Object -First 1
  $actual = (Get-FileHash -Algorithm SHA256 (Join-Path $tmp $name)).Hash.ToLower()
  if (-not $expected -or $expected -ne $actual) {
    Write-Error "foreman: $name does not match its SHA-256 in SHA256SUMS; nothing was installed."
  }
  Write-Host 'SHA-256 checked.'

  $ghReady = $false
  if (Get-Command gh -ErrorAction SilentlyContinue) {
    & gh auth status *> $null
    $ghReady = $LASTEXITCODE -eq 0
  }
  if ($ghReady) {
    & gh attestation verify (Join-Path $tmp $name) --repo $Repo *> $null
    if ($LASTEXITCODE -ne 0) { Write-Error "foreman: $name has no valid attestation from $Repo; nothing was installed." }
    Write-Host "Attestation verified: built by the release workflow of $Repo."
  } else {
    Write-Host 'Not checked where it was built: that needs gh, logged in (gh attestation verify).'
  }

  New-Item -ItemType Directory -Force -Path $Dir | Out-Null
  & tar.exe -xzf (Join-Path $tmp $name) -C $Dir --strip-components=1
  if ($LASTEXITCODE -ne 0) { Write-Error 'foreman: could not unpack the archive.' }
} finally {
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
Write-Host "foreman $(& $Exe version) is installed in $Dir."

# Ready to use from here: its hooks in Claude Code's settings (the old file kept as settings.json.bak), autostart at
# every logon, and the server running now.
& $Exe install-hooks
& $Exe install-autostart
Start-Process -FilePath $Exe -ArgumentList 'start' -WindowStyle Hidden
for ($i = 0; $i -lt 40; $i++) {
  try { Invoke-WebRequest -UseBasicParsing -Uri "$Url/" -TimeoutSec 2 | Out-Null; break } catch { Start-Sleep -Milliseconds 250 }
}

# The page opens in the browser, where Install app puts foreman in a window of its own.
if (-not $env:FOREMAN_NO_OPEN) {
  # Windows PowerShell 5.1 takes what a program writes to stderr as an error, which here would end the script.
  $opened = $false
  try { & $Exe open 2> $null; $opened = $LASTEXITCODE -eq 0 } catch { $opened = $false }
  if (-not $opened) { Start-Process $Url }
}
Write-Host ''
Write-Host "foreman is running at $Url. Press Install app in its header to have it in a window of its own."
$userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
if (($userPath -split ';') -notcontains $Dir) {
  Write-Host ''
  Write-Host "To type just foreman, add $Dir to your PATH:"
  Write-Host "  [Environment]::SetEnvironmentVariable('Path', `"$Dir;`" + [Environment]::GetEnvironmentVariable('Path', 'User'), 'User')"
}
