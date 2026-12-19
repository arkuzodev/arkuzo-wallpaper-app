param([string]$Screenshot)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $env:TEMP 'arkuzo-tests'
New-Item -ItemType Directory -Force $out | Out-Null
Copy-Item (Join-Path $root 'Microsoft.Web.WebView2.Core.dll') $out -Force
$exe = Join-Path $out 'MultiMonitorTest.exe'
$refs = 'System', 'System.Core', 'System.Drawing', 'System.Device', 'System.Windows.Forms', 'System.Web.Extensions',
  'System.IO.Compression', 'System.IO.Compression.FileSystem', 'System.Management' | ForEach-Object { "/reference:$_.dll" }
& C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /platform:x64 /main:Arkuzo.MultiMonitorTest "/out:$exe" @refs `
  "/reference:$root\Microsoft.Web.WebView2.Core.dll" "$root\src\*.cs" "$PSScriptRoot\MultiMonitorTest.cs"
if ($LASTEXITCODE -ne 0) { throw 'Test build failed' }
if ($Screenshot) { & $exe $Screenshot } else { & $exe }
exit $LASTEXITCODE
