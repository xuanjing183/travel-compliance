$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$data = Join-Path $repo 'artifacts/integration/runtime'
New-Item -ItemType Directory -Force -Path $data | Out-Null
$env:PYTHONPATH = Join-Path $repo 'src'
$env:TRAVEL_DESK_HOST = '127.0.0.1'
$env:TRAVEL_DESK_POLICIES_DIR = Join-Path $repo 'tests/fixtures/policies'
$env:TRAVEL_DESK_PROVIDERS_DIR = Join-Path $repo 'tests/fixtures/providers'
$env:TRAVEL_DESK_DATA_DIR = $data
$env:TRAVEL_DESK_DB = Join-Path $data 'app.sqlite'
$env:TRAVEL_DESK_CHECKPOINT_DB = Join-Path $data 'checkpoints.sqlite'
$env:TRAVEL_DESK_UPLOAD_DIR = Join-Path $data 'uploads'
$env:TRAVEL_DESK_LLM_MODE = 'fake'
$env:TRAVEL_DESK_PROVIDER_MODE = 'demo'
$env:DEMO_TODAY = '2026-10-20'
$env:TRAVEL_DESK_PORT = '8010'
Set-Location $repo
& "$repo/.venv/Scripts/python.exe" -B -m travel_desk
