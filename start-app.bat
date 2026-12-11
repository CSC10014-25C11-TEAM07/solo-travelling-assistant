@echo off
setlocal EnableExtensions EnableDelayedExpansion
chcp 65001 >nul

if /I "%~1"=="--worker-backend" goto :worker_backend
if /I "%~1"=="--worker-mobile" goto :worker_mobile

title Solo Travelling Assistant - 1-Click Launcher

set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
set "BACKEND_DIR=%ROOT%\backend"
set "MOBILE_DIR=%ROOT%\mobile"
set "PORT=8002"
set "CHECK_ONLY=0"
if /I "%~1"=="--check" set "CHECK_ONLY=1"

echo ============================================================
echo   Solo Travelling Assistant - Starting Backend ^& Mobile
echo ============================================================
echo.

REM ------------------------------------------------------------
REM 1. Verify folders exist
REM ------------------------------------------------------------
if not exist "%BACKEND_DIR%\main.py" (
  echo [ERROR] Could not find backend\main.py under "%ROOT%".
  pause
  exit /b 1
)
if not exist "%MOBILE_DIR%\package.json" (
  echo [ERROR] Could not find mobile\package.json under "%ROOT%".
  pause
  exit /b 1
)

REM ------------------------------------------------------------
REM 2. Resolve working Python interpreter (prefer backend\.venv)
REM ------------------------------------------------------------
set "STA_PY="
if exist "%BACKEND_DIR%\.venv\Scripts\python.exe" (
  "%BACKEND_DIR%\.venv\Scripts\python.exe" -c "import fastapi, uvicorn" >nul 2>&1
  if not errorlevel 1 (
    set "STA_PY=%BACKEND_DIR%\.venv\Scripts\python.exe"
  ) else (
    echo [WARN] backend\.venv failed to import fastapi/uvicorn. Checking Python 3.12...
  )
)

if not defined STA_PY (
  for /f "usebackq delims=" %%P in (`py -3.12 -c "import sys; print(sys.executable)" 2^>nul`) do (
    "%%P" -c "import fastapi, uvicorn" >nul 2>&1
    if not errorlevel 1 set "STA_PY=%%P"
  )
)

if not defined STA_PY (
  where python >nul 2>&1
  if not errorlevel 1 (
    python -c "import fastapi, uvicorn" >nul 2>&1
    if not errorlevel 1 (
      for /f "usebackq delims=" %%P in (`where python`) do if not defined STA_PY set "STA_PY=%%P"
    )
  )
)

if not defined STA_PY (
  echo [ERROR] No Python environment with fastapi ^& uvicorn was found.
  echo         Run inside backend\:
  echo           py -3.12 -m venv .venv
  echo           .\.venv\Scripts\python.exe -m pip install -r requirements.txt
  pause
  exit /b 1
)
echo [OK] Python   : %STA_PY%

REM ------------------------------------------------------------
REM 3. Detect active LAN IPv4 and sync mobile\.env automatically
REM ------------------------------------------------------------
set "LAN_IP=127.0.0.1"
set "ENV_CHANGED=0"
set "STA_MOBILE_DIR=%MOBILE_DIR%"
set "STA_PORT=%PORT%"

for /f "usebackq tokens=1,2 delims=|" %%A in (`powershell -NoProfile -ExecutionPolicy Bypass -Command "$virt = 'vEthernet|WSL|Docker|Tailscale|ZeroTier|VirtualBox|VMware|TAP|Loopback|Bluetooth|Hyper-V'; $ip = $null; try { $cfgs = @(Get-NetIPConfiguration -ErrorAction Stop | Where-Object { $_.IPv4DefaultGateway -and $_.IPv4Address }); $phys = @($cfgs | Where-Object { $_.InterfaceAlias -notmatch $virt }); $pick = if ($phys.Count -gt 0) { $phys[0] } elseif ($cfgs.Count -gt 0) { $cfgs[0] } else { $null }; if ($pick) { $ip = ($pick.IPv4Address | Select-Object -First 1).IPAddress } } catch { }; if (-not $ip) { try { $nics = @([System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | Where-Object { $_.OperationalStatus -eq 'Up' -and $_.NetworkInterfaceType -ne 'Loopback' -and $_.Name -notmatch $virt -and $_.Description -notmatch $virt }); foreach ($n in $nics) { $props = $n.GetIPProperties(); if ($props.GatewayAddresses.Count -gt 0) { $addr = $props.UnicastAddresses | Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' } | Select-Object -First 1; if ($addr) { $ip = $addr.Address.IPAddressToString; break } } } } catch { } }; if (-not $ip) { $ip = '127.0.0.1' }; $envPath = Join-Path $env:STA_MOBILE_DIR '.env'; $exPath = Join-Path $env:STA_MOBILE_DIR '.env.example'; if (-not (Test-Path $envPath) -and (Test-Path $exPath)) { Copy-Item $exPath $envPath }; $target = 'EXPO_PUBLIC_API_URL=http://' + $ip + ':' + $env:STA_PORT; $changed = '0'; $utf8NoBom = New-Object System.Text.UTF8Encoding $false; if (Test-Path $envPath) { $lines = Get-Content -LiteralPath $envPath; $found = $false; $out = [string[]]@(foreach ($l in $lines) { if ($l -match '^EXPO_PUBLIC_API_URL=') { $found = $true; if ($l -ne $target) { $changed = '1' }; $target } else { $l } }); if (-not $found) { $out = [string[]]@($out + $target); $changed = '1' }; if ($changed -eq '1') { [System.IO.File]::WriteAllLines($envPath, $out, $utf8NoBom) } } else { [System.IO.File]::WriteAllLines($envPath, [string[]]@($target, 'EXPO_PUBLIC_ADAPT_MOCK_ENABLED=false'), $utf8NoBom); $changed = '1' }; Write-Output ($ip + '|' + $changed)"`) do (
  set "LAN_IP=%%A"
  set "ENV_CHANGED=%%B"
)

echo [OK] LAN IPv4 : %LAN_IP%
if "%ENV_CHANGED%"=="1" (
  echo [OK] Updated mobile\.env -^> EXPO_PUBLIC_API_URL=http://%LAN_IP%:%PORT%
  set "STA_EXPO_CLEAR=--clear"
) else (
  echo [OK] mobile\.env already points to http://%LAN_IP%:%PORT%
  set "STA_EXPO_CLEAR="
)

REM ------------------------------------------------------------
REM 4. Ensure Node.js & mobile dependencies are ready
REM ------------------------------------------------------------
where npx.cmd >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js / npx.cmd not found on PATH. Please install Node.js LTS.
  pause
  exit /b 1
)

if not exist "%MOBILE_DIR%\node_modules" (
  echo [INFO] Installing mobile dependencies via npm ci...
  pushd "%MOBILE_DIR%"
  call npm.cmd ci
  if errorlevel 1 (
    popd
    echo [ERROR] npm ci failed in mobile\.
    pause
    exit /b 1
  )
  popd
)
echo [OK] Mobile dependencies ready.

REM ------------------------------------------------------------
REM 5. Configure backend .env flag (optional)
REM ------------------------------------------------------------
set "STA_UVICORN_EXTRA="
if exist "%BACKEND_DIR%\.env" (
  set "STA_UVICORN_EXTRA=--env-file .env"
  echo [OK] Found backend\.env - AI API config will be loaded ^(OpenAI / Gemini^).
) else (
  echo [INFO] No backend\.env found - starting with offline/fallback AI mode.
)

if "%CHECK_ONLY%"=="1" (
  echo.
  echo [CHECK OK] Preflight passed. Skipping window launch ^(--check mode^).
  exit /b 0
)

REM ------------------------------------------------------------
REM 6. Launch Backend & Expo in dedicated windows
REM ------------------------------------------------------------
echo.
set "BACKEND_STATUS=STOPPED"
for /f "usebackq delims=" %%S in (`powershell -NoProfile -Command "$listen = Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue; if (-not $listen) { 'STOPPED'; exit 0 }; try { $r = Invoke-RestMethod -Uri ('http://127.0.0.1:' + %PORT% + '/health') -TimeoutSec 2; if ($r.status -eq 'ok') { 'HEALTHY' } else { 'OCCUPIED' } } catch { 'OCCUPIED' }"`) do set "BACKEND_STATUS=%%S"

if /I "%BACKEND_STATUS%"=="HEALTHY" (
  echo [INFO] Backend is already healthy on port %PORT% ^(/health ok^) - skipping duplicate launch.
) else if /I "%BACKEND_STATUS%"=="OCCUPIED" (
  echo [WARN] Port %PORT% is already in use by another process that did not pass /health!
  echo        Free port %PORT% or stop the conflicting process before starting the backend.
) else (
  echo [START] Launching FastAPI Backend on http://0.0.0.0:%PORT% ...
  start "Solo Travelling - Backend" /D "%BACKEND_DIR%" cmd /k call "%~f0" --worker-backend
  timeout /t 2 /nobreak >nul
)

echo [START] Launching Expo Mobile ^& Web on http://localhost:8081 ...
start "Solo Travelling - Mobile and Web" /D "%MOBILE_DIR%" cmd /k call "%~f0" --worker-mobile

echo.
echo ============================================================
echo   Both servers are starting in separate windows!
echo ============================================================
echo   Backend Health ^(PC^)   : http://127.0.0.1:%PORT%/health
echo   Backend Health ^(LAN^)  : http://%LAN_IP%:%PORT%/health
echo   Expo Web ^(Browser^)    : http://localhost:8081
echo   Expo Go ^(Phone Wi-Fi^) : Scan QR in the Expo window
echo                           or open exp://%LAN_IP%:8081
echo ============================================================
echo.
echo Press any key to close this launcher window ^(servers stay running^)...
pause >nul
exit /b 0

:worker_backend
chcp 65001 >nul
set "PYTHONUTF8=1"
title Solo Travelling - Backend ^(Port %STA_PORT%^)
echo Starting FastAPI Backend on http://0.0.0.0:%STA_PORT% ...
"%STA_PY%" -m uvicorn main:app --reload --host 0.0.0.0 --port %STA_PORT% %STA_UVICORN_EXTRA%
exit /b %ERRORLEVEL%

:worker_mobile
chcp 65001 >nul
title Solo Travelling - Mobile ^& Web ^(Expo^)
echo Starting Expo Dev Server ^(LAN + Web^)...
call npx.cmd expo start --lan %STA_EXPO_CLEAR%
exit /b %ERRORLEVEL%
