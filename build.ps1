param([string]$OutputName = 'Arkuzo.exe')
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) { throw "csc.exe not found at $csc" }

$wv2Core = Join-Path $root "Microsoft.Web.WebView2.Core.dll"
$wv2Loader = Join-Path $root "WebView2Loader.dll"
if (-not (Test-Path $wv2Core) -or -not (Test-Path $wv2Loader)) {
  Write-Host "Downloading Microsoft.Web.WebView2 (1.0.2903.40)..."
  $nupkg = Join-Path $env:TEMP "arkuzo-wv2.zip"
  $wvTmp = Join-Path $env:TEMP "arkuzo-wv2-extract"
  Invoke-WebRequest -Uri "https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2/1.0.2903.40" -OutFile $nupkg -UseBasicParsing
  if (Test-Path $wvTmp) { Remove-Item $wvTmp -Recurse -Force }
  Expand-Archive -Path $nupkg -DestinationPath $wvTmp -Force
  Copy-Item (Join-Path $wvTmp "lib\net462\Microsoft.Web.WebView2.Core.dll") $wv2Core -Force
  Copy-Item (Join-Path $wvTmp "runtimes\win-x64\native\WebView2Loader.dll") $wv2Loader -Force
  Remove-Item $nupkg, $wvTmp -Recurse -Force
}

$outExe = Join-Path $root $OutputName
$ico = Join-Path $root "assets\arkuzo.ico"
$srcs = Get-ChildItem (Join-Path $root "src") -Filter "*.cs" | Select-Object -ExpandProperty FullName

# What the uninstaller may delete: the files of this version and those that older versions left behind.
$list = Join-Path ([IO.Path]::GetTempPath()) "arkuzo-files-$PID.txt"
$shipped = @(git -C $root ls-files --cached --others --exclude-standard -- assets ui wallpapers) + @(git -C $root log --diff-filter=DR --no-renames --name-only --format= -- assets ui wallpapers) | Where-Object { $_ } | Sort-Object -Unique
if (-not $shipped) { throw "git could not list the files Arkuzo consists of" }
[IO.File]::WriteAllLines($list, [string[]]$shipped)

$args = @(
  "/nologo",
  "/target:winexe",
  "/platform:x64",
  "/optimize+",
  "/out:$outExe",
  "/win32icon:$ico",
  "/resource:$root\assets\setup.jpg,setup.jpg",
  "/resource:$root\assets\setup-logo.png,setup-logo.png",
  "/resource:$list,files.txt",
  "/resource:$root\docs\ai-guide.md,ai-guide.md",
  "/resource:$root\docs\widgets.md,widgets.md",
  "/reference:System.dll",
  "/reference:System.Core.dll",
  "/reference:System.Drawing.dll",
  "/reference:System.Device.dll",
  "/reference:System.Windows.Forms.dll",
  "/reference:System.Web.Extensions.dll",
  "/reference:System.Security.dll",
  "/reference:System.IO.Compression.dll",
  "/reference:System.IO.Compression.FileSystem.dll",
  "/reference:System.Management.dll",
  "/reference:System.Runtime.dll",
  "/reference:System.Threading.Tasks.dll",
  "/reference:System.Runtime.InteropServices.WindowsRuntime.dll",
  "/reference:System.Runtime.WindowsRuntime.dll",
  "/reference:$env:windir\System32\WinMetadata\Windows.Foundation.winmd",
  "/reference:$env:windir\System32\WinMetadata\Windows.Media.winmd",
  "/reference:$env:windir\System32\WinMetadata\Windows.Storage.winmd",
  "/reference:$wv2Core"
) + $srcs

& $csc @args
Remove-Item $list
if ($LASTEXITCODE -ne 0) { throw "Build failed with exit code $LASTEXITCODE" }
Get-Item $outExe | Select-Object FullName, Length
