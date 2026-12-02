"""Standard-library source-contract checks. Does NOT execute or parse PowerShell.
Patterns guard selected regressions only; these are not full semantic proofs.
No executables, certificates, network, artifacts, or trust stores are touched.
"""
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "desktop/scripts"


class ReleaseSourceContracts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.publish = (SCRIPTS / "publish-release.ps1").read_text()
        cls.sign = (SCRIPTS / "Sign-AdsOpsRelease.ps1").read_text()
        cls.verify = (SCRIPTS / "Test-AdsOpsRelease.ps1").read_text()

    def test_stable_signing_fails_closed(self):
        stable = self.sign.split("} elseif ($UseLocalOrgCert.IsPresent)")[0]
        self.assertIn("if ($sig.Status -ne 'Valid') { throw", stable)
        self.assertNotIn("UnknownError", stable)
        self.assertIn("unsigned publication forbidden", self.publish)
        self.assertIn("unsigned signing fallback is forbidden", self.sign)
        self.assertIn("ADSOPS_SIGN_PFX_PATH", self.publish)
        self.assertNotIn("UseLocalOrgCert", self.publish)

    def test_independent_identity_timestamp_and_chain(self):
        self.assertIn("$env:ADSOPS_EXPECTED_PUBLISHER_SUBJECT", self.sign)
        self.assertIn("$cert.Subject -ne $ExpectedPublisherSubject", self.sign)
        self.assertIn("if (-not $chain.Build($cert)) { throw", self.sign)
        self.assertIn("$timestampUri.Scheme -ne 'https'", self.sign)
        self.assertIn("TimeStamperCertificate", self.verify)
        self.assertIn("$signature.Status -ne 'Valid'", self.verify)
        self.assertIn("SHA-256 mismatch", self.verify)
        self.assertIn("SignerCertificate.Subject -ne $ExpectedPublisherSubject", self.verify)
        self.assertNotIn("Import-Certificate", self.sign)
        self.assertNotIn("TrustedPublisher", self.sign)

    def test_verifier_precedes_execution_and_bounded_own_process(self):
        self.assertLess(self.publish.index('"Test-AdsOpsRelease.ps1"'), self.publish.index("Start-Process"))
        self.assertEqual(self.publish.count('"Test-AdsOpsRelease.ps1"'), 2)
        self.assertIn("WaitForExit($SelfTestTimeoutSeconds * 1000)", self.publish)
        self.assertIn("$proc.Kill()", self.publish)
        self.assertIn("finally {", self.publish)
        self.assertIn("ADSOPS_DESKTOP_V260_SELFTEST_100_PASS", self.publish)
        self.assertNotRegex(self.publish, r"Start-Process[^\n]* -Wait(?: |$)")

    def test_private_no_overwrite_publication(self):
        self.assertIn('"backend\\private_releases"', self.publish)
        self.assertNotIn("frontend", self.publish)
        self.assertNotIn("https://adsops", self.publish)
        self.assertIn("mirror_urls = @()", self.publish)
        self.assertIn("ticket_required = $true", self.publish)
        self.assertIn("/api/v1/extension/desktop-download-ticket", self.publish)
        self.assertIn("[guid]::NewGuid()", self.publish)
        self.assertNotIn("Remove-Item -Path $publishOut", self.publish)
        self.assertIn("[IO.File]::Move($pending, (Join-Path $releaseDir $name))", self.publish)
        self.assertIn("Destination changed; publication blocked", self.publish)
        for key in ("version", "min_supported_version", "ext_version", "authenticode_signed", "download_url", "mirror_urls", "sha256", "size_bytes", "published_at", "release_notes"):
            self.assertRegex(self.publish, rf"(?m)^    {re.escape(key)} =")


if __name__ == "__main__":
    unittest.main()
