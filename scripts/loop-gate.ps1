# LuxAlgo-AI Full-Stack Loop Engineering Verification Gate
# Runs Web App (typecheck + chaos tests + build + 24-check QA) AND Mobile (unit tests + APK + optional S22 Ultra --user 0 deploy & UI tour)
param(
    [string]$Device = "R5CT42YEMMM",
    [switch]$SkipWebQa,
    [switch]$SkipMobileDevice
)

$ErrorActionPreference = "Stop"
$RepoRoot = "e:\APP-JARVIS\LuxAlgo-AI"
$MobileRoot = Join-Path $RepoRoot "mobile\PersonalAIBot-Trading"
$ApkPath = Join-Path $MobileRoot "composeApp\build\outputs\apk\debug\composeApp-debug.apk"

Write-Host "`n============================================================"
Write-Host "  LuxAlgo-AI Loop Engineering Full-Stack Verification Gate"
Write-Host "============================================================`n"

# 1. Web App Typecheck + Chaos/Safety Tests + Production Build
Set-Location $RepoRoot
Write-Host "[GATE 1/4] Web App: pnpm typecheck && pnpm test && pnpm build"
pnpm typecheck
if ($LASTEXITCODE -ne 0) { throw "Web typecheck failed" }
pnpm test
if ($LASTEXITCODE -ne 0) { throw "Web chaos/safety tests failed" }
pnpm build
if ($LASTEXITCODE -ne 0) { throw "Web build failed" }

# 2. Live Web App 24-Check QA Sweep (if server is up on 127.0.0.1:4000)
if (-not $SkipWebQa) {
    Write-Host "`n[GATE 2/4] Web App Live QA: pnpm qa:loop"
    $serverUp = $false
    try {
        $h = Invoke-RestMethod "http://127.0.0.1:4000/api/health" -TimeoutSec 3
        if ($h.ok) { $serverUp = $true }
    } catch {}
    if ($serverUp) {
        pnpm qa:loop
        if ($LASTEXITCODE -ne 0) { throw "Web qa:loop failed" }
    } else {
        Write-Host "[WARN] Web server not listening on 127.0.0.1:4000 — start 'pnpm start' to run live qa:loop"
    }
}

# 3. Mobile KMP Unit Tests & Debug APK Build
Write-Host "`n[GATE 3/4] Mobile KMP: :composeApp:testDebugUnitTest :composeApp:assembleDebug"
Set-Location $MobileRoot
.\gradlew.bat :composeApp:testDebugUnitTest :composeApp:assembleDebug --console=plain
if ($LASTEXITCODE -ne 0) { throw "Mobile Gradle test/build failed" }

# 4. Optional Galaxy S22 Ultra --user 0 Deploy & Automated UI Tour
if (-not $SkipMobileDevice) {
    $adbOnline = (adb devices 2>&1 | Select-String "$Device\s+device")
    if ($adbOnline) {
        Write-Host "`n[GATE 4/4] Galaxy S22 Ultra ($Device) detected — installing strictly with --user 0"
        adb -s $Device install -r --user 0 $ApkPath
        if ($LASTEXITCODE -ne 0) { throw "ADB install --user 0 failed" }
        $u95 = adb -s $Device shell dumpsys package com.personalaibot.trading | Select-String "User 95:.*installed=true"
        if ($u95) { throw "CLONE GUARD VIOLATION: User 95 installed=true!" }
        Write-Host "[PASS] Anti-Clone Guard verified (User 95: installed=false)"
        pwsh -File (Join-Path $RepoRoot "scripts\mobile-loop-qa.ps1") -Device $Device
    } else {
        Write-Host "`n[GATE 4/4] ADB_SKIPPED: Device $Device not connected (Gradle tests + APK still verified)"
    }
}

Write-Host "`n=== ALL LOOP ENGINEERING GATES PASSED ==="
