# LuxAlgo-AI Mobile Loop Engineering Automated UI & Logcat QA Suite (Samsung Galaxy S22 Ultra)
param(
    [string]$Device = "R5CT42YEMMM",
    [string]$OutDir = "C:\Users\skyli\.gemini\antigravity\brain\f9d2bed3-30e5-4e5f-917f-09f3d25b395a\scratch\mobile_qa"
)

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$ErrorActionPreference = "Continue"

function Dump-Screen([string]$Tag) {
    $xmlLocal = Join-Path $OutDir "$Tag.xml"
    $pngLocal = Join-Path $OutDir "$Tag.png"
    adb -s $Device shell uiautomator dump /sdcard/qa_ui.xml | Out-Null
    adb -s $Device pull /sdcard/qa_ui.xml $xmlLocal | Out-Null
    adb -s $Device exec-out screencap -p > $pngLocal
    return $xmlLocal
}

function Tap-Text([string]$XmlPath, [string]$Pattern) {
    $coord = python -c "
import xml.etree.ElementTree as ET, re, sys
root = ET.parse(sys.argv[1]).getroot()
pat = sys.argv[2]
for n in root.iter('node'):
    txt = (n.attrib.get('text','') + ' ' + n.attrib.get('content-desc','')).strip()
    if re.search(pat, txt, re.IGNORECASE):
        m = re.findall(r'\d+', n.attrib.get('bounds',''))
        if len(m) == 4:
            x = (int(m[0]) + int(m[2])) // 2
            y = (int(m[1]) + int(m[3])) // 2
            print(f'{x} {y} | {txt}')
            sys.exit(0)
print('NOT_FOUND')
" $XmlPath $Pattern
    if ($coord -eq "NOT_FOUND" -or [string]::IsNullOrWhiteSpace($coord)) {
        Write-Host "[WARN] Element not found for pattern: $Pattern"
        return $false
    }
    $parts = $coord.Split("|")[0].Trim().Split(" ")
    Write-Host "[TAP] $coord"
    adb -s $Device shell input tap $parts[0] $parts[1]
    Start-Sleep -Seconds 2
    return $true
}

Write-Host "=== Mobile Loop Engineering QA Sweep ($Device) ==="
adb -s $Device logcat -c
adb -s $Device shell input keyevent KEYCODE_WAKEUP
adb -s $Device shell wm dismiss-keyguard
adb -s $Device shell am force-stop com.personalaibot.trading
Start-Sleep -Milliseconds 600
adb -s $Device shell am start --user 0 -n com.personalaibot.trading/.MainActivity | Out-Null
Start-Sleep -Seconds 4

# 1. Watchlist Tab
$xml1 = Dump-Screen "01_watchlist"
Write-Host "[CHECK] 01_watchlist captured"

# 2. Chart Tab
Tap-Text $xml1 "กราฟ|Chart" | Out-Null
Start-Sleep -Seconds 2
$xml2 = Dump-Screen "02_chart"
Write-Host "[CHECK] 02_chart captured"

# 3. Quant Tab (Chat + Auto-Bot subtab)
Tap-Text $xml2 "Quant" | Out-Null
Start-Sleep -Seconds 2
$xml3 = Dump-Screen "03_quant_chat"
Write-Host "[CHECK] 03_quant_chat captured"
if (Tap-Text $xml3 "บอทอัตโนมัติ|Auto-Bot") {
    Start-Sleep -Seconds 2
    $xml3b = Dump-Screen "03b_quant_autobot"
    Write-Host "[CHECK] 03b_quant_autobot captured"
}

# 4. Alerts Tab
Tap-Text $xml3 "การแจ้งเตือน|Alerts" | Out-Null
Start-Sleep -Seconds 2
$xml4 = Dump-Screen "04_alerts"
Write-Host "[CHECK] 04_alerts captured"

# 5. Menu Tab
Tap-Text $xml4 "เมนู|Menu" | Out-Null
Start-Sleep -Seconds 2
$xml5 = Dump-Screen "05_menu"
Write-Host "[CHECK] 05_menu captured"

# 6. Check crashes & errors in logcat
Write-Host "`n=== LOGCAT ERRORS / CRASHES ==="
$errs = adb -s $Device logcat -d -v time -s AndroidRuntime:E PABot/App:W PABot/Market:W PABot/GeminiLive:W PABot/Voice:W PABot/Memory:W
if ($errs) { $errs | Select-Object -Last 40 } else { Write-Host "ZERO ERRORS OR WARNINGS!" }

Write-Host "`n=== INSTALL USER CHECK (Prevent Clone App) ==="
adb -s $Device shell dumpsys package com.personalaibot.trading | Select-String "User 0:|User 95:"
