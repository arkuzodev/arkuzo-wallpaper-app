# Writes catalog.json, the list the Workshop tab reads: one line per theme, newest first. release.ps1 runs it.
# Dates cannot be read from the folders, so known themes keep theirs and "updated" moves with the version.
$ErrorActionPreference = 'Stop'
$file = Join-Path $PSScriptRoot 'catalog.json'
$today = (Get-Date).ToString('yyyy-MM-dd')
$utf8 = New-Object Text.UTF8Encoding($false)
$known = @()
if (Test-Path $file) { $known = @(([IO.File]::ReadAllText($file, $utf8) | ConvertFrom-Json).themes) }

$ids = @(Get-ChildItem $PSScriptRoot -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'octos.json') } | ForEach-Object { $_.Name })
$order = @($ids | Where-Object { $known.id -notcontains $_ }) + @($known.id | Where-Object { $ids -contains $_ })

$lines = foreach ($id in $order) {
  $folder = Join-Path $PSScriptRoot $id
  $theme = [IO.File]::ReadAllText((Join-Path $folder 'octos.json'), $utf8) | ConvertFrom-Json
  $old = $known | Where-Object { $_.id -eq $id }
  $entry = [ordered]@{
    id = $id
    added = if ($old) { $old.added } else { $today }
    updated = if ($old -and $old.version -eq $theme.version) { $old.updated } else { $today }
    size = [long](Get-ChildItem $folder -Recurse -File | Measure-Object Length -Sum).Sum
  }
  foreach ($key in 'name', 'author', 'version', 'category', 'tags', 'description', 'image') { $entry[$key] = $theme.$key }
  $entry.options = [ordered]@{}
  foreach ($option in $theme.options.PSObject.Properties) {
    $entry.options[$option.Name] = [ordered]@{ label = $option.Value.label }
    if ($option.Value.options) { $entry.options[$option.Name].options = @($option.Value.options) }
  }
  $entry | ConvertTo-Json -Depth 6 -Compress
}
[IO.File]::WriteAllText($file, "{""themes"":[`n" + ($lines -join ",`n") + "`n]}`n", $utf8)
Write-Host "Workshop catalog: $($order.Count) themes"
