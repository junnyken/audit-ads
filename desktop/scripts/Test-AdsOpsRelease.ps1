[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$ExePath,
    [Parameter(Mandatory = $true)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$ExpectedSha256,
    [Parameter(Mandatory = $true)][string]$ExpectedPublisherSubject
)

# Read-only verification: never launches the executable or imports certificates.
$ErrorActionPreference = 'Stop'
$path = (Resolve-Path -LiteralPath $ExePath).Path
if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw 'Executable not found.' }
$hash = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
if ($hash -ne $ExpectedSha256.ToLowerInvariant()) { throw 'SHA-256 mismatch; do not run this executable.' }
$signature = Get-AuthenticodeSignature -LiteralPath $path
if ($signature.Status -ne 'Valid') {
    throw "Authenticode verification failed: $($signature.Status). No certificate trust changes were made."
}
if ($null -eq $signature.SignerCertificate -or $signature.SignerCertificate.Subject -ne $ExpectedPublisherSubject) {
    throw 'Publisher does not match the independently approved publisher subject.'
}
if ($null -eq $signature.TimeStamperCertificate) {
    throw 'No verified timestamp certificate is present; release acceptance remains blocked.'
}
[pscustomobject]@{
    Sha256 = $hash
    SignatureStatus = [string]$signature.Status
    Publisher = $signature.SignerCertificate.Subject
    PublisherThumbprint = $signature.SignerCertificate.Thumbprint
    FileVersion = (Get-Item -LiteralPath $path).VersionInfo.FileVersion
    ProductVersion = (Get-Item -LiteralPath $path).VersionInfo.ProductVersion
    TimestampPresent = $true
    WindowsRuntimeAcceptance = 'NOT_RUN'
} | ConvertTo-Json
