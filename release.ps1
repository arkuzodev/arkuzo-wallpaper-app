param(
  [Parameter(Mandatory = $true)]
  [string]$Version,
  [string[]]$Notes = @("Performance improvements and bug fixes"),
  # The branch this version is published on: version.json links to its zip. Without it, the branch that is checked out.
  [ValidateSet('main', 'beta')]
  [string]$Channel
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $Channel) { $Channel = if ((git -C $root rev-parse --abbrev-ref HEAD) -eq 'beta') { 'beta' } else { 'main' } }

# A new Workshop theme is no release: every app reads the Workshop from GitHub, a higher version would only show everybody an update notice.
$last = git -C $root log -1 --format=%H -- version.json
$notApp = ':!workshop', ':!tests', ':!*.md', ':!release.ps1'
if (-not (git -C $root diff --name-only $last -- . $notApp) -and -not (git -C $root ls-files --others --exclude-standard -- . $notApp)) {
  throw "Nothing in the app has changed since the last version. Workshop themes only need a commit and a push."
}

# 1. Update VERSION
[IO.File]::WriteAllText((Join-Path $root "VERSION"), "$Version`n", (New-Object Text.UTF8Encoding($false)))

# 2. Update AutoUpdater.cs CurrentVersion
$updaterPath = Join-Path $root "src\AutoUpdater.cs"
$updaterSrc = [IO.File]::ReadAllText($updaterPath, (New-Object Text.UTF8Encoding($false)))
$updaterSrc = [regex]::Replace($updaterSrc, 'public const string CurrentVersion = "[^"]+";', "public const string CurrentVersion = `"$Version`";")
[IO.File]::WriteAllText($updaterPath, $updaterSrc, (New-Object Text.UTF8Encoding($false)))

# 3. Update version.json
$vObj = [ordered]@{
  version = $Version
  date = (Get-Date).ToString("yyyy-MM-dd")
  notes = $Notes
  downloadUrl = "https://github.com/arkuzodev/arkuzo-wallpaper-app/archive/refs/heads/$Channel.zip"
  releaseUrl = "https://github.com/arkuzodev/arkuzo-wallpaper-app/releases/latest"
}
[IO.File]::WriteAllText((Join-Path $root "version.json"), ($vObj | ConvertTo-Json -Depth 4), (New-Object Text.UTF8Encoding($false)))

# The list of the Workshop tab
& (Join-Path $root "workshop\update-catalog.ps1")

# 4. Build Arkuzo.exe
& (Join-Path $root "build.ps1")

# 5. Package dist\Arkuzo-win-x64.zip
$distDir = Join-Path $root "dist"
$stageDir = Join-Path $distDir "Arkuzo"
$zipPath = Join-Path $distDir "Arkuzo-win-x64.zip"
if (Test-Path $stageDir) { Remove-Item $stageDir -Recurse -Force }
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
New-Item -ItemType Directory -Force -Path $stageDir | Out-Null

Copy-Item (Join-Path $root "Arkuzo.exe") $stageDir
Copy-Item (Join-Path $root "Microsoft.Web.WebView2.Core.dll") $stageDir
Copy-Item (Join-Path $root "WebView2Loader.dll") $stageDir
Copy-Item (Join-Path $root "VERSION") $stageDir
Copy-Item (Join-Path $root "version.json") $stageDir
Copy-Item (Join-Path $root "assets") $stageDir -Recurse
Copy-Item (Join-Path $root "ui") $stageDir -Recurse
Copy-Item (Join-Path $root "wallpapers") $stageDir -Recurse

Compress-Archive -Path "$stageDir\*" -DestinationPath $zipPath -Force
Remove-Item $stageDir -Recurse -Force
Write-Host "Packaged release: $zipPath"
