"""Offline only: run pytest --noconftest; no DB fixtures or packaged executables."""
import hashlib
import json
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from app.api.deps import get_context
from app.api.v1.routers import extension
from app.core.errors import AuthenticationError, TooManyRequestsError
from app.services import ip_shield


@pytest.fixture
def release(tmp_path, monkeypatch):
    archive = tmp_path / 'release.zip'
    archive.write_bytes(b'fixture archive, never executable')
    manifest = tmp_path / 'release.json'
    manifest.write_text(json.dumps({
        'version': '5.1.0', 'sha256': hashlib.sha256(archive.read_bytes()).hexdigest(),
        'authenticode_signed': True, 'download_url': 'https://untrusted.invalid/?ticket=secret',
        'secret_path': '/private/secret',
    }))
    monkeypatch.setattr(ip_shield, '_DESKTOP_RELEASE_ZIP_PATH', archive)
    monkeypatch.setattr(ip_shield, '_DESKTOP_MANIFEST_PATH', manifest)
    return archive, manifest


def test_matching_hash_enables_only_experimental_download(release):
    result = extension.desktop_release_status(SimpleNamespace())
    assert result == {
        'version': '5.1.0', 'available': False, 'experimental_download_available': True,
        'sha256': hashlib.sha256(release[0].read_bytes()).hexdigest(),
        'checksum_status': 'matched', 'trust_state': 'unverified', 'status': 'unverified',
    }
    assert 'secret' not in json.dumps(result)
    assert 'https' not in json.dumps(result)


@pytest.mark.parametrize('kind,status', [('missing', 'missing'), ('changed', 'checksum_mismatch'), ('bad_manifest', 'checksum_unknown'), ('list_manifest', 'checksum_unknown')])
def test_metadata_failure_states(release, kind, status):
    archive, manifest = release
    if kind == 'missing':
        archive.unlink()
    elif kind == 'changed':
        archive.write_bytes(b'changed')
    else:
        manifest.write_text('[]' if kind == 'list_manifest' else 'invalid')
    result = ip_shield.get_desktop_release_metadata()
    assert result['available'] is False
    assert result['status'] == status
    assert result['experimental_download_available'] is False
    if kind in ('bad_manifest', 'list_manifest'):
        assert result['version'] is None


def test_legacy_metadata_contract(release):
    assert extension.desktop_release_meta(SimpleNamespace()) == json.loads(release[1].read_text())
    release[1].unlink()
    assert extension.desktop_release_meta(SimpleNamespace()) == {'version': '5.1.0', 'ext_version': '2.11.0'}


def test_legacy_ticket_route_preserves_guards(monkeypatch):
    ctx = SimpleNamespace(session=None, workspace_id='ws', actor_id='user',
                          workspace=None, user=None, audit=None, commit=Mock())
    monkeypatch.setattr(extension, 'get_settings', lambda: None)
    calls = []
    guards = []
    for name in ('check_anti_harvesting_velocity', 'enforce_daily_ip_quota'):
        guard = Mock(side_effect=lambda *a, _name=name, **kw: calls.append(_name))
        monkeypatch.setattr(extension, name, guard)
        guards.append(guard)
    issue = Mock(side_effect=lambda *a, **kw: calls.append('issue') or {'legacy': True})
    monkeypatch.setattr(extension, 'issue_desktop_download_ticket', issue)
    assert extension.create_desktop_download_ticket(ctx) == {'legacy': True}
    assert calls == ['check_anti_harvesting_velocity', 'enforce_daily_ip_quota', 'issue']
    ctx.commit.assert_called_once()
    for guard in guards:
        issue.reset_mock()
        ctx.commit.reset_mock()
        guard.side_effect = TooManyRequestsError('limited')
        with pytest.raises(TooManyRequestsError):
            extension.create_desktop_download_ticket(ctx)
        issue.assert_not_called()
        ctx.commit.assert_not_called()
        guard.side_effect = None


def test_legacy_helper_and_release_preserve_ticket_security(release, monkeypatch):
    settings = SimpleNamespace(jwt_secret='offline-fixture-secret', api_prefix='/api/v1')
    monkeypatch.setattr(extension, 'get_settings', lambda: settings)
    monkeypatch.setattr(ip_shield, 'mint_canary_id', lambda *a: ('fixture', ip_shield.time.time()))
    audit = Mock()

    def mint():
        return ip_shield.issue_desktop_download_ticket(
            None, workspace=SimpleNamespace(id='ws', plan_tier='test'),
            user=SimpleNamespace(id='user'), audit=audit, settings=settings)

    result = mint()
    assert result['expires_in_seconds'] == 120
    assert result['version'] == '5.1.0'
    audit.record.assert_called_once()
    ticket = result['download_path'].split('?ticket=', 1)[1]
    path = Mock(return_value=release[0])
    monkeypatch.setattr(extension, 'get_desktop_release_zip_path', path)
    for invalid in ('', ticket + 'tampered'):
        with pytest.raises(AuthenticationError):
            extension.download_desktop_release(invalid)
    path.assert_not_called()
    response = extension.download_desktop_release(ticket)
    assert response.path == release[0]
    assert response.media_type == 'application/zip'
    with pytest.raises(AuthenticationError):
        extension.download_desktop_release(ticket)
    path.assert_called_once()
    monkeypatch.setattr(ip_shield.time, 'time', lambda: 1000)
    expired = mint()['download_path'].split('?ticket=', 1)[1]
    monkeypatch.setattr(ip_shield.time, 'time', lambda: 1121)
    with pytest.raises(AuthenticationError):
        extension.download_desktop_release(expired)
    path.assert_called_once()


def test_authenticated_additive_status(release):
    app = FastAPI()
    app.include_router(extension.router, prefix='/api/v1')
    app.dependency_overrides[get_context] = lambda: SimpleNamespace()
    with TestClient(app) as client:
        response = client.get('/api/v1/extension/desktop-release-status')
    assert response.status_code == 200
    assert response.json() == ip_shield.get_desktop_release_metadata()
    assert response.json()['available'] is False
    assert response.json()['trust_state'] == 'unverified'


def test_unauthorized_metadata_and_ticket_expose_nothing(release):
    app = FastAPI()
    app.include_router(extension.router, prefix='/api/v1')

    def unauthenticated():
        raise HTTPException(status_code=401, detail='Sign in required')

    app.dependency_overrides[get_context] = unauthenticated
    with TestClient(app) as client:
        for method, path in [('get', 'desktop-release-meta'), ('get', 'desktop-release-status'), ('post', 'desktop-download-ticket')]:
            response = getattr(client, method)(f'/api/v1/extension/{path}')
            assert response.status_code == 401
            assert response.json() == {'detail': 'Sign in required'}


def test_invalid_version_blocks_experimental_download(release):
    manifest = json.loads(release[1].read_text())
    manifest['version'] = 'invalid'
    release[1].write_text(json.dumps(manifest))
    result = ip_shield.get_desktop_release_metadata()
    assert result['checksum_status'] == 'matched'
    assert result['experimental_download_available'] is False
    assert result['available'] is False
