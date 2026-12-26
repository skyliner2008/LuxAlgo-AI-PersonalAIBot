param(
    [Parameter(Mandatory = $true)]
    [string]$Version,
    [Parameter(Mandatory = $true)]
    [int]$VersionCode,
    [string]$Notes = "",
    [string]$NotesFile = "",
    [switch]$SkipUpload
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$MobileDir = Join-Path $RepoRoot "mobile\PersonalAIBot-Trading"
$CleanVersion = $Version.Trim().TrimStart("v", "V")
$Tag = "v$CleanVersion"
$DistDir = Join-Path $RepoRoot "dist"
New-Item -ItemType Directory -Force -Path $DistDir | Out-Null

Write-Host "=== Building PersonalAIBot-Trading $Tag (versionCode=$VersionCode) ===" -ForegroundColor Cyan
Push-Location $MobileDir
try {
    & .\gradlew.bat :composeApp:testDebugUnitTest :composeApp:assembleRelease `
        "-PappVersionName=$CleanVersion" "-PappVersionCode=$VersionCode" --console=plain
    if ($LASTEXITCODE -ne 0) {
        throw "Gradle build/test failed with exit code $LASTEXITCODE"
    }
} finally {
    Pop-Location
}

$BuiltApk = Join-Path $MobileDir "composeApp\build\outputs\apk\release\composeApp-release.apk"
if (-not (Test-Path $BuiltApk)) {
    throw "Expected release APK not found at $BuiltApk"
}

$OutApk = Join-Path $DistDir "PersonalAIBot-Trading-$Tag.apk"
Copy-Item -Path $BuiltApk -Destination $OutApk -Force
$Hash = (Get-FileHash -Path $OutApk -Algorithm SHA256).Hash.ToLower()
$ShaFile = Join-Path $DistDir "PersonalAIBot-Trading-$Tag.sha256"
"$Hash  PersonalAIBot-Trading-$Tag.apk" | Set-Content -Path $ShaFile -Encoding UTF8
$SizeMb = [Math]::Round((Get-Item $OutApk).Length / 1MB, 2)
Write-Host "APK Ready: $OutApk ($SizeMb MB, SHA256=$Hash)" -ForegroundColor Green

if ($SkipUpload) {
    Write-Host "SkipUpload set — local build only." -ForegroundColor Yellow
    exit 0
}

if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
    throw "GitHub CLI (gh) not found. Install gh or pass -SkipUpload."
}

Push-Location $RepoRoot
try {
    $existing = & gh release view $Tag --json tagName 2>$null
    if ($LASTEXITCODE -eq 0 -and $existing) {
        Write-Host "Release $Tag already exists — uploading/replacing APK asset..." -ForegroundColor Yellow
        & gh release upload $Tag $OutApk $ShaFile --clobber
    } else {
        $argsList = @("release", "create", $Tag, $OutApk, $ShaFile, "--title", "PersonalAIBot-Trading $Tag", "--target", "main")
        if ($NotesFile -and (Test-Path $NotesFile)) {
            $argsList += @("--notes-file", $NotesFile)
        } elseif ($Notes) {
            $argsList += @("--notes", $Notes)
        } else {
            $argsList += "--generate-notes"
        }
        Write-Host "Publishing GitHub Release $Tag..." -ForegroundColor Cyan
        & gh @argsList
    }
    if ($LASTEXITCODE -ne 0) {
        throw "gh release command failed with exit code $LASTEXITCODE"
    }
    & gh release view $Tag --json url,tagName,assets --jq '{tag: .tagName, url: .url, assets: [.assets[] | {name: .name, size: .size}]}'
} finally {
    Pop-Location
}
