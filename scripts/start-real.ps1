$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
Set-Location $repo
$env:PYTHONPATH = Join-Path $repo 'src'
$env:TRAVEL_DESK_HOST = '127.0.0.1'
$env:TRAVEL_DESK_PORT = '8011'
$env:TRAVEL_DESK_LLM_MODE = 'real'
$env:TRAVEL_DESK_PROVIDER_MODE = 'live'
$env:DEMO_TODAY = Get-Date -Format 'yyyy-MM-dd'
$data = Join-Path $repo 'var/real'
$env:TRAVEL_DESK_DATA_DIR = $data
$env:TRAVEL_DESK_DB = Join-Path $data 'app.sqlite'
$env:TRAVEL_DESK_CHECKPOINT_DB = Join-Path $data 'checkpoints.sqlite'
$env:TRAVEL_DESK_UPLOAD_DIR = Join-Path $data 'uploads'
$python = Join-Path $repo '.venv/Scripts/python.exe'
& $python -B -c "from travel_desk.config import get_settings; from travel_desk.llm.dashscope import UsageMeter,api_key_present; s=get_settings(); UsageMeter.from_settings(s).check(); raise SystemExit(0 if api_key_present() else 'DASHSCOPE_API_KEY missing')"
if ($LASTEXITCODE -ne 0) { throw 'Real model preflight failed' }
& $python -B -m travel_desk
