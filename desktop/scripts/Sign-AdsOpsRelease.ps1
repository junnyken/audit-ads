[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$ExePath,
    [string]$PfxPath = $env:ADSOPS_SIGN_PFX_PATH,
    [string]$PfxPassword = $env:ADSOPS_SIGN_PFX_PASSWORD,
    [string]$ExpectedPublisherSubject = $env:ADSOPS_EXPECTED_PUBLISHER_SUBJECT,
    [string]$TimestampServer = "https://timestamp.digicert.com",
    [switch]$UseLocalOrgCert
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $ExePath)) {
    throw "Khong tim thay file EXE: $ExePath"
}

$resolvedExe = (Resolve-Path -LiteralPath $ExePath).Path
$releaseDir = Split-Path -Parent $resolvedExe
$exeName = Split-Path -Leaf $resolvedExe
$timestampUri = $null
if (-not [Uri]::TryCreate($TimestampServer, [UriKind]::Absolute, [ref]$timestampUri) -or
    $timestampUri.Scheme -ne 'https' -or [string]::IsNullOrWhiteSpace($timestampUri.Host)) {
    throw 'HTTPS timestamp service required.'
}
if (-not $UseLocalOrgCert -and [string]::IsNullOrWhiteSpace($ExpectedPublisherSubject)) {
    throw 'Independently approved publisher subject required for stable signing.'
}
if ($UseLocalOrgCert -and -not [string]::IsNullOrWhiteSpace($PfxPath)) {
    throw 'Choose either stable PFX signing or explicit local development signing.'
}
$signedBy = $null

if (-not [string]::IsNullOrWhiteSpace($PfxPath) -and (Test-Path -LiteralPath $PfxPath)) {
    $secPwd = if ([string]::IsNullOrEmpty($PfxPassword)) { $null } else { ConvertTo-SecureString $PfxPassword -AsPlainText -Force }
    $cert = if ($secPwd) {
        New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($PfxPath, $secPwd)
    } else {
        New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($PfxPath)
    }
    if ($cert.Subject -ne $ExpectedPublisherSubject -or -not $cert.HasPrivateKey) {
        throw 'PFX publisher mismatch or missing private key.'
    }
    if ($cert.NotBefore -gt (Get-Date) -or $cert.NotAfter -le (Get-Date)) { throw 'Signing certificate is not currently valid.' }
    $chain = New-Object System.Security.Cryptography.X509Certificates.X509Chain
    try {
        $chain.ChainPolicy.RevocationMode = [System.Security.Cryptography.X509Certificates.X509RevocationMode]::Online
        $chain.ChainPolicy.UrlRetrievalTimeout = [TimeSpan]::FromSeconds(15)
        if (-not $chain.Build($cert)) { throw 'Signing certificate chain validation failed.' }
    } finally { $chain.Dispose() }
    $sig = Set-AuthenticodeSignature -FilePath $resolvedExe -Certificate $cert -HashAlgorithm SHA256 -TimestampServer $TimestampServer
    if ($sig.Status -ne 'Valid') { throw "Authenticode signing failed: $($sig.Status)" }
    $expectedHash = (Get-FileHash -LiteralPath $resolvedExe -Algorithm SHA256).Hash
    & (Join-Path $PSScriptRoot 'Test-AdsOpsRelease.ps1') -ExePath $resolvedExe `
        -ExpectedSha256 $expectedHash -ExpectedPublisherSubject $ExpectedPublisherSubject
    $signedBy = "$($cert.Subject) [$($sig.Status)]"
} elseif ($UseLocalOrgCert.IsPresent) {
    $subject = "CN=AdsOps Pro Community Publisher, O=AdsOps Agency Control Center"
    $cert = Get-ChildItem -Path Cert:\CurrentUser\My -CodeSigningCert |
        Where-Object { $_.Subject -eq $subject -and $_.NotAfter -gt (Get-Date).AddDays(30) } |
        Select-Object -First 1
    if (-not $cert) {
        $cert = New-SelfSignedCertificate `
            -Type CodeSigningCert `
            -Subject $subject `
            -FriendlyName "AdsOps Pro Community Code Signing" `
            -CertStoreLocation "Cert:\CurrentUser\My" `
            -NotAfter (Get-Date).AddYears(3)
    }
    $cerOut = Join-Path $releaseDir "AdsOps-Community-Publisher.cer"
    Export-Certificate -Cert $cert -FilePath $cerOut -Force | Out-Null
    $sig = Set-AuthenticodeSignature -FilePath $resolvedExe -Certificate $cert -HashAlgorithm SHA256
    if ($sig.Status -notin @('Valid', 'NotTrusted') -or $null -eq $sig.SignerCertificate -or
        $sig.SignerCertificate.Thumbprint -ne $cert.Thumbprint) { throw 'Local development signature failed.' }
    $signedBy = "$($cert.Subject) [$($sig.Status)] (LOCAL DEVELOPMENT ONLY; not stable verified)"
} else {
    throw 'PFX required; unsigned signing fallback is forbidden.'
}

$hash = (Get-FileHash -Path $resolvedExe -Algorithm SHA256).Hash.ToLowerInvariant()
$shaFile = Join-Path $releaseDir "SHA256SUMS.txt"
"$hash  $exeName" | Set-Content -Path $shaFile -Encoding ascii

Write-Output "SHA256=$hash"
Write-Output "SIGNATURE=$signedBy"
