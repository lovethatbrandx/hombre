"""Regression tests for middleware ordering, Supabase auth, and RBAC enforcement."""

from __future__ import annotations

import base64
import os
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

import app as app_module
import routes.security as security_module
import routes.settings as settings_module
import routes.supabase as supabase_module

_ENV_KEYS = (
    "DASHBOARD_USER",
    "DASHBOARD_PASSWORD",
    "DASHBOARD_ROLE",
    "DASHBOARD_USERS",
    "SUPABASE_URL",
    "SUPABASE_KEY",
    "SUPABASE_SERVICE_KEY",
)


def _basic(user: str, password: str) -> dict[str, str]:
    token = base64.b64encode(f"{user}:{password}".encode()).decode()
    return {"Authorization": f"Basic {token}"}


class _FakeSupabaseAdminAPI:
    def __init__(self, tokens: dict[str, tuple[str, str]]) -> None:
        self._tokens = tokens
        self.signed_out_calls: list[tuple[str, str]] = []

    def sign_out(self, token: str, scope: str = "global"):
        self.signed_out_calls.append((token, scope))
        target = self._tokens.get(token)
        if not target:
            return
        if scope == "global":
            email = target[0]
            for k in [k for k, v in self._tokens.items() if v[0] == email]:
                self._tokens.pop(k, None)
        else:
            self._tokens.pop(token, None)


class _FakeSupabaseAuth:
    def __init__(self, tokens: dict[str, tuple[str, str]], logins: dict[tuple[str, str], str] | None = None) -> None:
        self._tokens = tokens
        self._logins = logins or {}
        self.admin = _FakeSupabaseAdminAPI(tokens)

    def get_user(self, token: str):
        if token not in self._tokens:
            raise ValueError("invalid jwt")
        email, role = self._tokens[token]
        return SimpleNamespace(
            user=SimpleNamespace(id="uid-1", email=email, user_metadata={"role": role})
        )

    def sign_in_with_password(self, creds: dict):
        key = (creds["email"], creds["password"])
        if key not in self._logins:
            raise ValueError("invalid credentials")
        tok = self._logins[key]
        return SimpleNamespace(
            session=SimpleNamespace(access_token=tok),
            user=SimpleNamespace(id="uid-1", email=creds["email"]),
        )

    def sign_in_with_otp(self, payload: dict):
        return SimpleNamespace(user=None)

    def sign_out(self):
        return None


class _FakeSupabaseClient:
    def __init__(self, tokens: dict[str, tuple[str, str]], logins: dict[tuple[str, str], str] | None = None) -> None:
        self.auth = _FakeSupabaseAuth(tokens, logins)


@pytest.fixture(autouse=True)
def _isolated_env(monkeypatch, tmp_path):
    """Isolate env vars, .env paths, logs, rate-limiter, and Supabase clients per test."""
    saved_env = {k: os.environ.get(k) for k in _ENV_KEYS}
    for var in _ENV_KEYS:
        os.environ.pop(var, None)

    honcho_env = tmp_path / "honcho.env"
    honcho_env.write_text(
        "LLM_OPENAI_API_KEY=sk-secret-test-key\n"
        "DB_CONNECTION_URI=postgres://user:pass@db/honcho\n"
        "DASHBOARD_USERS=admin:AdminPass123:admin,viewer:ViewerPass123:viewer\n"
    )
    hombre_env = tmp_path / "hombre.env"
    log_dir = tmp_path / "logs"
    monkeypatch.setattr(settings_module, "HONCHO_ENV_PATH", str(honcho_env))
    monkeypatch.setattr(settings_module, "_HOMBRE_ENV_PATH", hombre_env)
    monkeypatch.setattr(settings_module, "BACKUP_DIR", tmp_path / "backups")
    monkeypatch.setattr(settings_module, "AUDIT_LOG_DIR", log_dir)
    monkeypatch.setattr(settings_module, "AUDIT_LOG_FILE", log_dir / "audit.log")
    monkeypatch.setattr(security_module, "LOG_DIR", log_dir)

    # Isolate AccessLogger and RateLimiter state by rebuilding the middleware stack fresh per test
    orig_access_init = security_module.AccessLogger.__init__

    def _isolated_access_init(self, log_dir_arg=None):
        orig_access_init(self, log_dir)

    monkeypatch.setattr(security_module.AccessLogger, "__init__", _isolated_access_init)
    app_module.app.middleware_stack = None

    # Default mock: prevent any live Supabase network calls across security, settings, and app modules
    monkeypatch.setattr(security_module, "get_admin_client", lambda: None)
    monkeypatch.setattr(settings_module, "get_admin_client", lambda: None)
    monkeypatch.setattr(app_module, "get_supabase_client", lambda: None)
    monkeypatch.setattr(app_module, "get_supabase_admin_client", lambda: None)

    security_module._users_cache.clear()
    supabase_module.reset_clients()
    try:
        yield tmp_path
    finally:
        security_module._users_cache.clear()
        supabase_module.reset_clients()
        app_module.app.middleware_stack = None
        for k, v in saved_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v


def test_middleware_order_runs_headers_before_supabase_before_rbac():
    """Starlette wraps middlewares LIFO; verify effective outermost-to-innermost order."""
    names = [m.cls.__name__ for m in app_module.app.user_middleware]
    assert names == [
        "EnhancedSecurityHeadersMiddleware",
        "RequestLoggingMiddleware",
        "RateLimitMiddleware",
        "SupabaseAuthMiddleware",
        "RoleBasedAuthMiddleware",
    ]


def test_supabase_login_and_rbac_end_to_end(monkeypatch):
    """Unauthenticated requests receive 401; /api/auth/login remains reachable and issues Bearer tokens
    that are uniformly enforced by RoleBasedAuthMiddleware."""
    os.environ["SUPABASE_URL"] = "https://example.supabase.co"
    os.environ["SUPABASE_KEY"] = "anon-key-1234567890"
    os.environ["SUPABASE_SERVICE_KEY"] = "svc-key-1234567890"

    fake_client = _FakeSupabaseClient(
        tokens={
            "viewer-jwt": ("viewer@example.com", "viewer"),
            "editor-jwt": ("editor@example.com", "editor"),
            "admin-jwt": ("admin@example.com", "admin"),
        },
        logins={
            ("admin@example.com", "SecretPass!"): "admin-jwt",
            ("viewer@example.com", "ViewerPass!"): "viewer-jwt",
        },
    )
    monkeypatch.setattr(security_module, "get_admin_client", lambda: fake_client)
    monkeypatch.setattr(app_module, "get_supabase_client", lambda: fake_client)

    with TestClient(app_module.app) as client:
        assert client.get("/api/health").status_code == 200
        status_resp = client.get("/api/auth/status")
        assert status_resp.status_code == 200
        assert status_resp.json()["configured"] is True

        # Unauthenticated requests fail closed with 401
        assert client.get("/api/settings/read").status_code == 401
        assert client.get("/api/settings/supabase").status_code == 401
        assert (
            client.post(
                "/api/settings/supabase",
                json={"SUPABASE_URL": "https://evil.example", "SUPABASE_KEY": "k", "SUPABASE_SERVICE_KEY": "s"},
            ).status_code
            == 401
        )
        assert client.post("/api/settings/write", json={"settings": {}}).status_code == 401

        # Public auth endpoints remain reachable without prior Bearer token
        bad_login = client.post("/api/auth/login", json={"email": "admin@example.com", "password": "wrong"})
        assert bad_login.status_code == 401
        good_login = client.post("/api/auth/login", json={"email": "admin@example.com", "password": "SecretPass!"})
        assert good_login.status_code == 200
        admin_tok = good_login.json()["token"]
        assert admin_tok == "admin-jwt"

        viewer_login = client.post("/api/auth/login", json={"email": "viewer@example.com", "password": "ViewerPass!"})
        assert viewer_login.status_code == 200
        viewer_tok = viewer_login.json()["token"]

        # Supabase viewer & editor are denied /api/settings/* with 403
        for tok in (viewer_tok, "editor-jwt"):
            hdr = {"Authorization": f"Bearer {tok}"}
            assert client.get("/api/settings/read", headers=hdr).status_code == 403
            assert client.get("/api/settings/supabase", headers=hdr).status_code == 403
            assert (
                client.post(
                    "/api/settings/supabase",
                    headers=hdr,
                    json={"SUPABASE_URL": "https://evil.example", "SUPABASE_KEY": "k", "SUPABASE_SERVICE_KEY": "s"},
                ).status_code
                == 403
            )
            assert client.post("/api/settings/write", headers=hdr, json={"settings": {}}).status_code == 403

        # Supabase admin succeeds using the token returned by /api/auth/login
        admin_hdr = {"Authorization": f"Bearer {admin_tok}"}
        read_resp = client.get("/api/settings/read", headers=admin_hdr)
        assert read_resp.status_code == 200
        assert read_resp.json()["sections"]["llm"]["LLM_OPENAI_API_KEY"] == "sk-secret-test-key"
        assert client.get("/api/settings/supabase", headers=admin_hdr).status_code == 200
        assert client.post("/api/auth/logout", json={}).status_code == 200


def test_supabase_missing_service_key_fails_closed():
    """If SUPABASE_URL + SUPABASE_KEY are set without service key, Bearer auth must fail closed (401)."""
    os.environ["SUPABASE_URL"] = "https://example.supabase.co"
    os.environ["SUPABASE_KEY"] = "anon-key-1234567890"

    with TestClient(app_module.app) as client:
        r = client.get("/api/settings/supabase", headers={"Authorization": "Bearer any-token"})
        assert r.status_code == 401


def test_mixed_supabase_and_basic_auth_both_work_with_rbac(monkeypatch):
    """When both Supabase and DASHBOARD_USERS are configured, both Bearer and Basic credentials authenticate
    and enforce identical RBAC rules."""
    os.environ["SUPABASE_URL"] = "https://example.supabase.co"
    os.environ["SUPABASE_KEY"] = "anon-key-1234567890"
    os.environ["SUPABASE_SERVICE_KEY"] = "svc-key-1234567890"
    os.environ["DASHBOARD_USERS"] = "admin:AdminPass123:admin,viewer:ViewerPass123:viewer"

    fake_client = _FakeSupabaseClient({"sb-admin": ("admin@example.com", "admin")})
    monkeypatch.setattr(security_module, "get_admin_client", lambda: fake_client)

    with TestClient(app_module.app) as client:
        assert client.get("/api/settings/supabase", headers={"Authorization": "Bearer sb-admin"}).status_code == 200
        assert client.get("/api/settings/read", headers=_basic("admin", "AdminPass123")).status_code == 200
        assert client.get("/api/settings/read", headers=_basic("viewer", "ViewerPass123")).status_code == 403
        assert client.get("/api/settings/supabase", headers=_basic("viewer", "ViewerPass123")).status_code == 403
        assert client.get("/api/settings/backups", headers=_basic("viewer", "ViewerPass123")).status_code == 403
        assert client.get("/api/settings/read").status_code == 401


def test_basic_auth_settings_reads_and_unified_password_persistence(tmp_path):
    """Basic Auth viewer cannot read .env secrets; admin updating users with password=None keeps disk and cache identical
    even when starting from single-user DASHBOARD_USER/DASHBOARD_PASSWORD without DASHBOARD_USERS in .env."""
    honcho_env = tmp_path / "single_user.env"
    honcho_env.write_text("LLM_OPENAI_API_KEY=sk-secret-test-key\n")
    settings_module.HONCHO_ENV_PATH = str(honcho_env)

    os.environ["DASHBOARD_USER"] = "solo"
    os.environ["DASHBOARD_PASSWORD"] = "SoloPass123"
    os.environ["DASHBOARD_ROLE"] = "admin"

    with TestClient(app_module.app) as client:
        resp = client.post(
            "/api/settings/users",
            headers=_basic("solo", "SoloPass123"),
            json={
                "users": [
                    {"username": "solo", "password": None, "role": "admin"},
                    {"username": "bob", "password": "BobPass123", "role": "viewer"},
                ]
            },
        )
        assert resp.status_code == 200
        # Both in-memory cache and .env must preserve solo's password identically
        assert security_module._users_cache["solo"]["password"] == "SoloPass123"
        assert "DASHBOARD_USERS=solo:SoloPass123:admin,bob:BobPass123:viewer" in honcho_env.read_text()
        # New viewer bob is immediately enforced in middleware and denied /api/settings/read
        assert client.get("/api/settings/read", headers=_basic("bob", "BobPass123")).status_code == 403
        assert client.get("/api/settings/read", headers=_basic("solo", "SoloPass123")).status_code == 200


def test_runtime_supabase_config_resets_clients_and_tolerates_audit_init_failure(monkeypatch):
    """POST /api/settings/supabase invalidates cached Supabase clients, immediately enforces auth,
    and does not fail 500 if audit client initialization raises an exception."""
    created_clients: list[tuple[str, str]] = []

    def _fake_create_client(url: str, key: str):
        created_clients.append((url, key))
        return SimpleNamespace(url=url, key=key)

    monkeypatch.setitem(sys.modules, "supabase", SimpleNamespace(create_client=_fake_create_client))

    # Initialize clients against v1 config
    os.environ["SUPABASE_URL"] = "https://v1.supabase.co"
    os.environ["SUPABASE_KEY"] = "anon-v1"
    os.environ["SUPABASE_SERVICE_KEY"] = "svc-v1"
    c1 = supabase_module.get_client()
    a1 = supabase_module.get_admin_client()
    assert (c1.url, c1.key) == ("https://v1.supabase.co", "anon-v1")
    assert (a1.url, a1.key) == ("https://v1.supabase.co", "svc-v1")

    # Simulate open-access initial config and broken audit client init
    os.environ.pop("SUPABASE_URL")
    os.environ.pop("SUPABASE_KEY")
    os.environ.pop("SUPABASE_SERVICE_KEY")

    def _boom():
        raise RuntimeError("invalid supabase url")

    monkeypatch.setattr(settings_module, "get_admin_client", _boom)

    with TestClient(app_module.app) as client:
        assert client.get("/api/auth/status").json()["configured"] is False
        r = client.post(
            "/api/settings/supabase",
            json={
                "SUPABASE_URL": "https://v2.supabase.co",
                "SUPABASE_KEY": "anon-v2-key-1234",
                "SUPABASE_SERVICE_KEY": "svc-v2-key-1234",
            },
        )
        # Must succeed 200 even though audit client init raised RuntimeError
        assert r.status_code == 200
        assert supabase_module.is_configured() is True

        # Cached clients must have been invalidated by reset_clients() and re-created with v2 values
        c2 = supabase_module.get_client()
        a2 = supabase_module.get_admin_client()
        assert c2 is not c1 and (c2.url, c2.key) == ("https://v2.supabase.co", "anon-v2-key-1234")
        assert a2 is not a1 and (a2.url, a2.key) == ("https://v2.supabase.co", "svc-v2-key-1234")

        # Subsequent unauthenticated overwrite is now rejected with 401
        r2 = client.post(
            "/api/settings/supabase",
            json={
                "SUPABASE_URL": "https://hijack.example.com",
                "SUPABASE_KEY": "evil-key-1234567890",
                "SUPABASE_SERVICE_KEY": "evil-svc-1234567890",
            },
        )
        assert r2.status_code == 401


def test_auth_status_restores_user_and_stays_public_for_anonymous(monkeypatch):
    """/api/auth/status remains public for anonymous callers (user=None) and restores
    the authenticated user when a valid Bearer token or Basic Auth header is supplied."""
    os.environ["SUPABASE_URL"] = "https://example.supabase.co"
    os.environ["SUPABASE_KEY"] = "anon-key-1234567890"
    os.environ["SUPABASE_SERVICE_KEY"] = "svc-key-1234567890"

    fake_client = _FakeSupabaseClient({"admin-jwt": ("admin@example.com", "admin")})
    monkeypatch.setattr(security_module, "get_admin_client", lambda: fake_client)
    monkeypatch.setattr(app_module, "get_supabase_admin_client", lambda: fake_client)

    with TestClient(app_module.app) as client:
        anon = client.get("/api/auth/status")
        assert anon.status_code == 200
        assert anon.json() == {"configured": True, "user": None}

        restored = client.get("/api/auth/status", headers={"Authorization": "Bearer admin-jwt"})
        assert restored.status_code == 200
        assert restored.json()["configured"] is True
        assert restored.json()["user"]["email"] == "admin@example.com"
        assert restored.json()["user"]["role"] == "admin"

        invalid = client.get("/api/auth/status", headers={"Authorization": "Bearer bogus"})
        assert invalid.status_code == 200
        assert invalid.json() == {"configured": True, "user": None}


def test_logout_revokes_only_caller_session_not_other_users(monkeypatch):
    """POST /api/auth/logout signs out only the caller's Bearer token with scope='local',
    leaving both another session of the same user and another user's session unaffected."""
    os.environ["SUPABASE_URL"] = "https://example.supabase.co"
    os.environ["SUPABASE_KEY"] = "anon-key-1234567890"
    os.environ["SUPABASE_SERVICE_KEY"] = "svc-key-1234567890"

    tokens = {
        "alice-jwt-1": ("alice@example.com", "admin"),
        "alice-jwt-2": ("alice@example.com", "admin"),
        "bob-jwt": ("bob@example.com", "admin"),
    }
    fake_client = _FakeSupabaseClient(tokens)
    monkeypatch.setattr(security_module, "get_admin_client", lambda: fake_client)
    monkeypatch.setattr(app_module, "get_supabase_admin_client", lambda: fake_client)

    with TestClient(app_module.app) as client:
        assert client.get("/api/settings/read", headers={"Authorization": "Bearer alice-jwt-1"}).status_code == 200
        assert client.get("/api/settings/read", headers={"Authorization": "Bearer alice-jwt-2"}).status_code == 200
        assert client.get("/api/settings/read", headers={"Authorization": "Bearer bob-jwt"}).status_code == 200

        # Alice logs out session 1: admin.sign_out must be called with scope="local"
        resp = client.post("/api/auth/logout", headers={"Authorization": "Bearer alice-jwt-1"})
        assert resp.status_code == 200
        assert fake_client.auth.admin.signed_out_calls == [("alice-jwt-1", "local")]

        # Session 1 is revoked, while Alice's second session and Bob's session continue working
        assert client.get("/api/settings/read", headers={"Authorization": "Bearer alice-jwt-1"}).status_code == 401
        assert client.get("/api/settings/read", headers={"Authorization": "Bearer alice-jwt-2"}).status_code == 200
        assert client.get("/api/settings/read", headers={"Authorization": "Bearer bob-jwt"}).status_code == 200


def test_frontend_exposes_login_action_and_reloads_workspaces_after_login():
    """Verify static/app.js renders a show-login button when signed out under Supabase auth
    and reloads workspaces after loginWithEmail() stores the Bearer token."""
    js = (Path(__file__).resolve().parent.parent / "static" / "app.js").read_text()
    assert 'data-action="show-login"' in js
    login_idx = js.index("async loginWithEmail()")
    login_block = js[login_idx : login_idx + 900]
    assert "localStorage.setItem('hombre_auth_token', data.token)" in login_block
    assert "await this.loadWorkspaces()" in login_block

