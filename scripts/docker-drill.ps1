param([switch]$ConfigOnly)
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
if ($env:DOCKER_HOST -or $env:DOCKER_CONTEXT) { throw 'Select a local Docker context without environment overrides.' }
if (!$ConfigOnly) {
$endpoint = docker context inspect --format '{{.Endpoints.docker.Host}}'
if ($LASTEXITCODE -ne 0 -or $endpoint -notmatch '^(npipe:////\./pipe/[^/]+|unix:///[^/].*)$') { throw 'A local Docker connection is required.' }
$engine = docker info --format '{{.OSType}}'
if ($LASTEXITCODE -ne 0 -or $engine -ne 'linux') { throw 'Start Docker Desktop in Linux container mode.' }
}
$id = 'nbbh-qa-' + [guid]::NewGuid().ToString('N')
$folder = ".local/$id"
$env:DRILL_SECRET = "./$folder/postgres"
$env:COMPOSE_DISABLE_ENV_FILE = '1'
$env:COMPOSE_ENV_FILES = $null
$env:COMPOSE_PARALLEL_LIMIT = '2'
$composeArgs = @('compose','-p',$id,'-f','compose.yaml','-f','compose.drill.yaml','--profile','ops')
function Invoke-DrillCompose {
  if ($ConfigOnly) {
    if ($args[0] -ne 'config') { throw 'Only configuration validation is permitted' }
    $options = $composeArgs[1..($composeArgs.Length-1)]
    if (Get-Command docker-compose -CommandType Application -ErrorAction SilentlyContinue) {
      & docker-compose @options @args
    } else {
      & docker @composeArgs @args
    }
  } else {
    & docker @composeArgs @args
  }
  if ($LASTEXITCODE -ne 0) { throw "Docker check failed during $($args[0])." }
}
function Get-DrillControl([string]$database, [switch]$CheckRows) {
  $options = @('run','--rm','-T','--no-deps','-e',"DRILL_DB=$database")
  if ($CheckRows) { $options += @('-e','NBBH_RECOVERY_CONTROLS=1') }
  $line = Invoke-DrillCompose @options report
  if ($line -isnot [string] -or !$line.StartsWith('{')) { throw 'Expected one reconciliation object.' }
  $data = $line | ConvertFrom-Json
  if ($data.ok -isnot [bool] -or !$data.ok -or
      $data.invoices -isnot [string] -or $data.invoices -ne '1' -or
      $data.receipts -isnot [string] -or $data.receipts -ne '1' -or
      $data.cash -isnot [string] -or $data.cash -ne '10000') { throw 'Unexpected reconciliation results.' }
  if ($CheckRows -and ($data.controlDigest -isnot [string] -or $data.controlDigest -cnotmatch '^[0-9a-f]{64}$')) {
    throw 'Missing recovery digest.'
  }
  return $line
}
$log = Join-Path (Get-Location) 'NBBH-Docker-result.txt'
function Write-DrillResult([string]$message) {
  Write-Host $message
  Add-Content -LiteralPath $log -Value $message -Encoding UTF8
}
$started = $false
$stage = "credential setup"
New-Item -ItemType Directory -Path $folder | Out-Null
try {
  Write-DrillResult "Run $id at $([DateTime]::UtcNow.ToString('o'))"
  if ($env:OS -ne "Windows_NT") { chmod 700 $folder; if ($LASTEXITCODE -ne 0) { throw "Directory permissions failed" } }
  $bytes = New-Object byte[] 32
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  [IO.File]::WriteAllText((Join-Path (Get-Location) $env:DRILL_SECRET), [BitConverter]::ToString($bytes).Replace('-','').ToLowerInvariant(), [Text.Encoding]::ASCII)
  if ($env:OS -ne 'Windows_NT') {
    chmod 444 $env:DRILL_SECRET
    if ($LASTEXITCODE -ne 0) { throw 'Cannot prepare bind mount' }
  }
  $stage = 'Compose validation'
  $config = Invoke-DrillCompose config --format json | ConvertFrom-Json
  if ($config.name -ne $id -or $config.volumes.pgdata.name -ne "${id}_pgdata" -or $config.volumes.credentials.name -ne "${id}_credentials") { throw 'Unexpected volume scope' }
  if (@($config.services.PSObject.Properties.Name).Count -ne 7) { throw 'Unexpected service count' }
  if ([IO.Path]::GetFullPath($config.secrets.postgres.file) -ne (Resolve-Path $env:DRILL_SECRET).Path) { throw 'Unexpected secret mount' }
  foreach ($svc in $config.services.PSObject.Properties) {
    if ($svc.Value.ports) { throw 'Drill must have no published ports' }
  }
  if ($ConfigOnly) {
    Write-DrillResult 'PASS configuration only, seven services, isolated volumes and no published ports'
    return
  }
  $started = $true
  $stage = 'image build'
  Invoke-DrillCompose build
  Write-DrillResult 'PASS image build'
  $stage = 'startup and access checks'
  Invoke-DrillCompose up -d postgres migrate api worker admin customer
  Invoke-DrillCompose run --rm -T --no-deps migrate scripts/desktop-check.mjs
  Write-DrillResult 'PASS website routes, sign-in and cashier access controls'
  $stage = 'sale and reconciliation'
  Invoke-DrillCompose run --rm -T --no-deps migrate scripts/qa-sale.mjs
  $before = Get-DrillControl local
  Write-DrillResult 'PASS single receipt, cash balance and worker processing'
  $stage = 'restart'
  Invoke-DrillCompose down
  Invoke-DrillCompose up -d postgres migrate api worker admin customer
  Invoke-DrillCompose run --rm -T --no-deps migrate scripts/desktop-check.mjs
  if ((Get-DrillControl local) -cne $before) { throw 'Restart totals differ' }
  Write-DrillResult 'PASS volume persistence after container replacement'
  $stage = 'restore'
  # Restart sign-ins change audit rows. Freeze the source after the access checks.
  Invoke-DrillCompose stop admin customer api worker
  $source = Get-DrillControl local -CheckRows
  Invoke-DrillCompose exec -T postgres pg_dump -U nbbh -Fc -f /tmp/qa.dump nbbh_local
  Invoke-DrillCompose exec -T postgres createdb -U nbbh nbbh_recovery
  Invoke-DrillCompose exec -T postgres pg_restore -U nbbh --exit-on-error --single-transaction -d nbbh_recovery /tmp/qa.dump
  if ((Get-DrillControl recovery -CheckRows) -cne $source) { throw 'Restore totals differ' }
  Write-DrillResult 'PASS restored database matches the original reconciled controls'
} catch {
  Write-DrillResult "FAIL $stage"
  throw
} finally {
  try {
    if ($started) { Invoke-DrillCompose down --volumes --rmi local }
  } finally {
    if (Test-Path -LiteralPath $env:DRILL_SECRET) { Remove-Item -LiteralPath $env:DRILL_SECRET -Force }
    Remove-Item -LiteralPath $folder
  }
}
Write-DrillResult 'PASS disposable Docker rehearsal complete'
