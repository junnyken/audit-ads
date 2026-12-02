param(
    [string]$Version = "5.1.0",
    [string]$MinSupportedVersion = "4.2.0",
    [string]$ExtVersion = "2.11.0",
    [string]$ExpectedPublisherSubject = $env:ADSOPS_EXPECTED_PUBLISHER_SUBJECT,
    [string]$TimestampServer = "https://timestamp.digicert.com",
    [ValidateRange(1, 600)][int]$SelfTestTimeoutSeconds = 60
)

$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$desktopDir = Split-Path -Parent $scriptDir
$repoRoot = Split-Path -Parent $desktopDir
$uiDir = Join-Path $desktopDir "DesktopUi"
$projPath = Join-Path $desktopDir "AdsOpsDesktop\AdsOpsDesktop.csproj"
$releaseDir = Join-Path $repoRoot "backend\private_releases"
$zipName = "AdsOps-Desktop-Pro-latest.zip"
$manifestName = "AdsOps-Desktop-Pro-latest.json"
foreach ($name in @($zipName, $manifestName)) {
    if (Test-Path -LiteralPath (Join-Path $releaseDir $name)) { throw "Destination exists; replacement requires separate review: $name" }
}
if ([string]::IsNullOrWhiteSpace($ExpectedPublisherSubject)) { throw "Independently approved publisher subject required." }
if ([string]::IsNullOrWhiteSpace($env:ADSOPS_SIGN_PFX_PATH) -or
    -not (Test-Path -LiteralPath $env:ADSOPS_SIGN_PFX_PATH -PathType Leaf)) {
    throw "Stable publication requires PFX; unsigned publication forbidden."
}
$stageRoot = Join-Path ([IO.Path]::GetTempPath()) ("adsops-release-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stageRoot -ErrorAction Stop | Out-Null
$publishOut = Join-Path $stageRoot "build"

Write-Host "[1/5] Building DesktopUi bundle..."
Push-Location $uiDir
try {
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "DesktopUi build failed ($LASTEXITCODE)." }
} finally {
    Pop-Location
}

Write-Host "[2/5] Publishing AdsOpsDesktop v$Version single-file win-x64..."
dotnet publish $projPath `
    -c Release `
    -r win-x64 `
    --self-contained true `
    -p:PublishSingleFile=true `
    -p:IncludeNativeLibrariesForSelfExtract=true `
    -p:DebugType=embedded `
    -o $publishOut
if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed ($LASTEXITCODE)." }

$exePath = Join-Path $publishOut "AdsOpsDesktop.exe"
if (-not (Test-Path $exePath)) { throw "Published executable missing at $exePath" }

Write-Host "[3/5] Signing and verifying..."
& (Join-Path $scriptDir "Sign-AdsOpsRelease.ps1") -ExePath $exePath `
    -ExpectedPublisherSubject $ExpectedPublisherSubject -TimestampServer $TimestampServer
$exeSha = (Get-FileHash -LiteralPath $exePath -Algorithm SHA256).Hash
& (Join-Path $scriptDir "Test-AdsOpsRelease.ps1") -ExePath $exePath `
    -ExpectedSha256 $exeSha -ExpectedPublisherSubject $ExpectedPublisherSubject

Write-Host "[4/5] Running verified executable self-test..."
$testOutFile = Join-Path $stageRoot "selftest.log"
$proc = Start-Process -FilePath $exePath -ArgumentList "--self-test" -PassThru -NoNewWindow -RedirectStandardOutput $testOutFile
try {
    if (-not $proc.WaitForExit($SelfTestTimeoutSeconds * 1000)) { throw "Self-test timeout; release blocked." }
    $proc.WaitForExit()
    $testText = if (Test-Path -LiteralPath $testOutFile) { Get-Content -LiteralPath $testOutFile -Raw } else { "" }
    if ($proc.ExitCode -ne 0 -or $testText -notmatch "ADSOPS_DESKTOP_V260_SELFTEST_100_PASS") {
        throw "Self-test failed or required sentinel missing."
    }
} finally {
    if (-not $proc.HasExited) { $proc.Kill(); $proc.WaitForExit(5000) | Out-Null }
    $proc.Dispose()
}
& (Join-Path $scriptDir "Test-AdsOpsRelease.ps1") -ExePath $exePath `
    -ExpectedSha256 $exeSha -ExpectedPublisherSubject $ExpectedPublisherSubject
Write-Host "[5/5] Preparing private artifacts..."
$latestZip = Join-Path $stageRoot $zipName
Compress-Archive -LiteralPath $exePath -DestinationPath $latestZip -CompressionLevel Optimal

$zipInfo = Get-Item $latestZip
$sizeMb = [Math]::Round($zipInfo.Length / 1MB, 2)
Write-Host "ZIP size: $sizeMb MB ($($zipInfo.Length) bytes)"
if ($zipInfo.Length -ge 95MB) {
    throw "ZIP size $sizeMb MB exceeds 95 MB GitHub safety limit."
}

$sha = (Get-FileHash -Path $latestZip -Algorithm SHA256).Hash.ToLowerInvariant()
$manifestObj = [ordered]@{
    version = $Version
    min_supported_version = $MinSupportedVersion
    ext_version = $ExtVersion
    authenticode_signed = $true
    publisher_subject = $ExpectedPublisherSubject
    download_url = "/api/v1/extension/desktop-release"
    mirror_urls = @()
    ticket_required = $true
    ticket_endpoint = "/api/v1/extension/desktop-download-ticket"
    metadata_endpoint = "/api/v1/extension/desktop-release-meta"
    sha256 = $sha
    size_bytes = $zipInfo.Length
    published_at = (Get-Date).ToUniversalTime().ToString("O")
    release_notes = "AdsOps Desktop Pro v$Version (Hybrid AI Policy & Content Studio + Multi-Layer Via Role Guardrail + Companion Extension v$ExtVersion)."
}
$manifestJson = $manifestObj | ConvertTo-Json -Depth 4
$stagedManifest = Join-Path $stageRoot $manifestName
[IO.File]::WriteAllText($stagedManifest, $manifestJson, (New-Object System.Text.UTF8Encoding($false)))
New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null
foreach ($name in @($zipName, $manifestName)) {
    if (Test-Path -LiteralPath (Join-Path $releaseDir $name)) { throw "Destination changed; publication blocked: $name" }
}
# Atomic per-file moves on destination filesystem; pair is not transactional.
# Failure may leave ZIP only. Never overwrite or roll back someone else's files.
foreach ($name in @($zipName, $manifestName)) {
    $pending = Join-Path $releaseDir ("." + [guid]::NewGuid().ToString('N') + ".pending")
    try {
        [IO.File]::Copy((Join-Path $stageRoot $name), $pending, $false)
        [IO.File]::Move($pending, (Join-Path $releaseDir $name))
    } finally {
        if (Test-Path -LiteralPath $pending) { Remove-Item -LiteralPath $pending -Force }
    }
}
Write-Host "Private release v$Version prepared; SHA256=$sha; staging retained: $stageRoot"
