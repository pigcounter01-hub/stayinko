param([switch]$TestAuth)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if (-not (Get-Command supabase -ErrorAction SilentlyContinue)) {
    throw 'Supabase CLI is required. Install it before running this script.'
}
if (-not $TestAuth -and -not (Get-Command python -ErrorAction SilentlyContinue)) {
    throw 'Python 3 is required to start the website.'
}
& supabase start
if ($LASTEXITCODE -ne 0) { throw 'Local Supabase failed to start. Check Docker Desktop.' }
# Existing local installs can have newer migration files after extracting an update.
& supabase migration up --local
if ($LASTEXITCODE -ne 0) { throw 'Could not apply pending local database migrations.' }
$json = & supabase status -o json
if ($LASTEXITCODE -ne 0) { throw 'Could not read local Supabase status.' }
$settings = ($json -join "`n") | ConvertFrom-Json
$api = [uri]$settings.API_URL
if (-not $api.IsLoopback) { throw 'Expected a local Supabase API address.' }
$key = $settings.PUBLISHABLE_KEY
if (-not $key) { $key = $settings.ANON_KEY }
if (-not $key) { throw 'No local public key is available.' }

$authConfig = Join-Path $PSScriptRoot '.local-auth.json'
$config = @{url = $api.AbsoluteUri; publishableKey = $key; helpIntake = $true} | ConvertTo-Json
[IO.File]::WriteAllText($authConfig, $config, [Text.UTF8Encoding]::new($false))
if ($TestAuth) {
    $env:STAYINKO_TEST_SUPABASE_URL = $api.AbsoluteUri
    $env:STAYINKO_TEST_PUBLISHABLE_KEY = $key
    & npm run test:auth:local
    exit $LASTEXITCODE
}
& python serve.py --auth-config $authConfig
exit $LASTEXITCODE
