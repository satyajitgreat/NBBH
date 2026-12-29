# Run in its own pwsh process. No Docker daemon or real target is used.
$ErrorActionPreference = 'Stop'
$root = Join-Path ([IO.Path]::GetTempPath()) ("nbbh-drill-test-" + [guid]::NewGuid().ToString('N'))
$launcher = Join-Path $root 'scripts/docker-drill.ps1'
$logFile = Join-Path $root 'NBBH-Docker-result.txt'
$env:DOCKER_HOST = $null
$env:DOCKER_CONTEXT = $null
function Invoke-FakeDocker {
  $global:LASTEXITCODE = 0
  if ($args[0] -eq 'context') { return 'unix:///var/run/docker.sock' }
  if ($args[0] -eq 'info') { return 'linux' }
  if ($args[0] -ne 'compose' -or $args[2] -notmatch '^nbbh-qa-[0-9a-f]{32}$') { throw 'Unexpected target' }
  $project = $args[2]
  if ($args -contains 'config') {
    return (@{
      name = $project
      volumes = @{ pgdata = @{name = "${project}_pgdata"}; credentials = @{name = "${project}_credentials"} }
      secrets = @{ postgres = @{ file = (Resolve-Path $env:DRILL_SECRET).Path } }
      services = @{ postgres=@{}; migrate=@{}; api=@{}; worker=@{}; report=@{}; admin=@{}; customer=@{} }
    } | ConvertTo-Json -Depth 5 -Compress)
  }
  if ($args -contains '--volumes') { $trace.cleaned = $true }
  if ($args -contains 'stop') {
    if (($args[-4..-1] -join ' ') -ne 'admin customer api worker') { throw 'Writers still active' }
    $trace.frozen = $true
  }
  if ($args -contains 'pg_dump') {
    if (!$trace.source) { throw 'Missing source snapshot' }
    $trace.dumped = $true
  }
  if ($args -contains 'pg_restore') {
    if (!$trace.dumped) { throw 'Missing dump' }
    $trace.restored = $true
  }
  if ($args[-1] -ne 'report') { return }
  $trace.reports++
  $result = [ordered]@{ok=$true; invoices='1'; receipts='1'; cash='10000'; physical=@{nested=@{label='A'}}}
  if ($trace.reports -eq 1 -and $scenario -eq 'malformed') { $result.ok = 'true' }
  if ($trace.reports -eq 2 -and $scenario -eq 'restart') { $result.physical.nested.label = 'a' }
  if ($args -contains 'NBBH_RECOVERY_CONTROLS=1') {
    if (!$trace.frozen) { throw 'Digest requested before stopping writers' }
    $result.controlDigest = 'a' * 64
    if ($args -contains 'DRILL_DB=local') { $trace.source = $true }
    elseif ($args -contains 'DRILL_DB=recovery' -and $trace.restored) {
      if ($scenario -eq 'changed') { $result.controlDigest = 'b' * 64 }
      if ($scenario -eq 'missing') { $result.Remove('controlDigest') }
      if ($scenario -eq 'extra') { Write-Output '{}' }
    } else { throw 'Unexpected recovery target' }
  }
  $result | ConvertTo-Json -Depth 5 -Compress
}
Set-Alias -Name docker -Value Invoke-FakeDocker -Scope Script
New-Item -ItemType Directory -Path $root | Out-Null
Push-Location
try {
  New-Item -ItemType Directory -Path (Join-Path $root 'scripts') | Out-Null
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot '../scripts/docker-drill.ps1') -Destination $launcher
  $cases = [ordered]@{
    valid = ''
    malformed = 'Unexpected reconciliation results.'
    restart = 'Restart totals differ'
    missing = 'Missing recovery digest.'
    changed = 'Restore totals differ'
    extra = 'Expected one reconciliation object.'
  }
  foreach ($scenario in $cases.Keys) {
    $trace = @{ reports=0 }
    $failure = ''
    try { & $launcher 6>$null } catch { $failure = $_.Exception.Message }
    if ($failure -cne $cases[$scenario]) { throw "Unexpected result for $scenario [$failure]" }
    if (!$trace.cleaned -or (Test-Path -LiteralPath $env:DRILL_SECRET)) { throw 'Cleanup failed' }
    if ($scenario -eq 'valid' -and (!$trace.restored -or $trace.reports -ne 4)) { throw 'Incomplete rehearsal' }
    Write-Output "PASS simulated Docker recovery $scenario"
  }
} finally {
  Pop-Location
  foreach ($path in @($logFile, $launcher)) {
    if (Test-Path -LiteralPath $path -PathType Leaf) { Remove-Item -LiteralPath $path }
  }
  foreach ($path in @((Join-Path $root 'scripts'), (Join-Path $root '.local'), $root)) {
    if (Test-Path -LiteralPath $path -PathType Container) { [IO.Directory]::Delete($path) }
  }
}
