$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $env:TEMP 'arkuzo-tests'
New-Item -ItemType Directory -Force $out | Out-Null
Copy-Item (Join-Path $root 'Microsoft.Web.WebView2.Core.dll'), (Join-Path $root 'WebView2Loader.dll') $out -Force
$refs = 'System', 'System.Core', 'System.Drawing', 'System.Device', 'System.Windows.Forms', 'System.Web.Extensions', 'System.Security',
  'System.IO.Compression', 'System.IO.Compression.FileSystem', 'System.Management' | ForEach-Object { "/reference:$_.dll" }
$refs += @(
  "/resource:$root\docs\ai-guide.md,ai-guide.md",
  "/resource:$root\docs\widgets.md,widgets.md",
  "/reference:System.Runtime.dll",
  "/reference:System.Threading.Tasks.dll",
  "/reference:System.Runtime.InteropServices.WindowsRuntime.dll",
  "/reference:System.Runtime.WindowsRuntime.dll",
  "/reference:$env:windir\System32\WinMetadata\Windows.Foundation.winmd",
  "/reference:$env:windir\System32\WinMetadata\Windows.Media.winmd",
  "/reference:$env:windir\System32\WinMetadata\Windows.Storage.winmd"
)
$env:ARKUZO_ROOT = $root   # for tests that need the ui folder
$failed = 0
foreach ($test in Get-ChildItem $PSScriptRoot -Filter '*Test.cs') {
  Write-Output "== $($test.BaseName)"
  $exe = Join-Path $out "$($test.BaseName).exe"
  & C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /platform:x64 "/main:Arkuzo.$($test.BaseName)" "/out:$exe" @refs `
    "/reference:$root\Microsoft.Web.WebView2.Core.dll" "$root\src\*.cs" $test.FullName
  if ($LASTEXITCODE -ne 0) { throw "$($test.BaseName) does not compile" }
  & $exe 2>&1 | Tee-Object -Variable log
  if ($LASTEXITCODE) {
    $failed++
    # Annotations are readable on GitHub without opening the log.
    if ($env:GITHUB_ACTIONS) { "$($log -match '^(FAIL|Unhandled|load=)' -join ' | ')" | ForEach-Object { "::error title=$($test.BaseName)::exit $LASTEXITCODE $_" } }
  }
}
exit $failed
