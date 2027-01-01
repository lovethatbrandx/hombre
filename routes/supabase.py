"""
Supabase client module for Hombre.

Provides lazy-initialized clients with anon and service role keys.
If Supabase isn't configured, everything falls back to file-based storage.

I sold my soul to Satan for this integration. Worst trade ever.
"""

import os
import logging
from typing import Optional, Any

log = logging.getLogger("hombre")

_client = None
_admin_client = None


def _supabase_url() -> str:
    return os.environ.get("SUPABASE_URL", "").strip()


def _supabase_key() -> str:
    return os.environ.get("SUPABASE_KEY", "").strip()


def _supabase_service_key() -> str:
    return os.environ.get("SUPABASE_SERVICE_KEY", "").strip()


def get_client():
    """Get the Supabase client (anon key)."""
    global _client
    url, key = _supabase_url(), _supabase_key()
    if _client is None and url and key:
        from supabase import create_client
        _client = create_client(url, key)
        log.info("Supabase anon client initialized")
    return _client


def get_admin_client():
    """Get the Supabase admin client (service key)."""
    global _admin_client
    url, service_key = _supabase_url(), _supabase_service_key()
    if _admin_client is None and url and service_key:
        from supabase import create_client
        _admin_client = create_client(url, service_key)
        log.info("Supabase admin client initialized")
    return _admin_client


def is_configured():
    """Check if Supabase is configured."""
    return bool(_supabase_url() and _supabase_key())


def is_admin_configured():
    """Check if Supabase admin (service key) is configured."""
    return bool(_supabase_url() and _supabase_service_key())


def reset_clients():
    """Reset clients (for testing or reconfiguration)."""
    global _client, _admin_client
    _client = None
    _admin_client = None
