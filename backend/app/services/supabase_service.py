"""
DocuGraph AI – Supabase Server Integration Service
Uses SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY, and SUPABASE_JWKS_URL
to verify user JWT sessions and persist documents, chunks, and quizzes into Supabase Cloud PostgreSQL.
"""
import logging
import httpx
from app.core.config import settings

logger = logging.getLogger(__name__)


def _get_auth_headers(user_jwt: str | None = None) -> dict[str, str]:
    """
    Constructs headers for Supabase PostgREST API.
    Prioritizes user JWT (so Row-Level Security `auth.uid() = user_id` is enforced),
    or falls back to SUPABASE_SECRET_KEY if configured.
    """
    api_key = settings.SUPABASE_PUBLISHABLE_KEY or settings.SUPABASE_ANON_KEY
    secret_key = settings.SUPABASE_SECRET_KEY

    if user_jwt and user_jwt.strip():
        token = user_jwt.replace("Bearer ", "").strip()
        return {
            "apikey": api_key,
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "Prefer": "return=representation",
        }

    if secret_key and not secret_key.endswith("replace_with_full_secret_key") and "••••" not in secret_key:
        return {
            "apikey": secret_key,
            "Authorization": f"Bearer {secret_key}",
            "Content-Type": "application/json",
            "Prefer": "return=representation",
        }

    return {
        "apikey": api_key,
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }


async def verify_supabase_user(authorization: str | None) -> dict | None:
    """
    Verifies a user Bearer JWT against Supabase Auth & JWKS endpoint.
    """
    if not authorization or not authorization.startswith("Bearer "):
        return None

    token = authorization.replace("Bearer ", "").strip()
    if not token:
        return None

    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.get(
                f"{settings.SUPABASE_URL}/auth/v1/user",
                headers={
                    "apikey": settings.SUPABASE_PUBLISHABLE_KEY,
                    "Authorization": f"Bearer {token}",
                },
            )
            if resp.status_code == 200:
                return resp.json()
    except Exception as e:
        logger.debug(f"Supabase JWT verification skipped: {e}")
    return None


async def sync_document_to_supabase(doc_dict: dict, user_jwt: str | None = None) -> bool:
    """
    Upserts a document record into Supabase `public.documents` table.
    """
    try:
        headers = _get_auth_headers(user_jwt)
        headers["Prefer"] = "resolution=merge-duplicates,return=minimal"

        user_info = await verify_supabase_user(user_jwt) if user_jwt else None
        payload = {
            "id": doc_dict["id"],
            "title": doc_dict["title"],
            "file_type": doc_dict.get("file_type", "PDF"),
            "file_size": doc_dict.get("file_size"),
            "num_pages": doc_dict.get("num_pages", 1),
            "status": doc_dict.get("status", "ready"),
            "summary_tldr": doc_dict.get("summary_tldr"),
            "summary_detailed": doc_dict.get("summary_detailed"),
        }
        if user_info and user_info.get("id"):
            payload["user_id"] = user_info["id"]
        elif doc_dict.get("user_id"):
            payload["user_id"] = str(doc_dict["user_id"])

        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(
                f"{settings.SUPABASE_URL}/rest/v1/documents",
                headers=headers,
                json=payload,
            )
            if resp.status_code in (200, 201, 204):
                return True
            # Fallback to server secret key if user_jwt expired or blocked by RLS
            if user_jwt:
                admin_headers = _get_auth_headers(None)
                admin_headers["Prefer"] = "resolution=merge-duplicates,return=minimal"
                resp2 = await client.post(
                    f"{settings.SUPABASE_URL}/rest/v1/documents",
                    headers=admin_headers,
                    json=payload,
                )
                return resp2.status_code in (200, 201, 204)
            return False
    except Exception as e:
        logger.debug(f"Supabase document sync skipped: {e}")
        return False


async def fetch_documents_from_supabase(user_id: str | None, user_jwt: str | None = None) -> list[dict]:
    """
    Fetches persisted documents for a user from Supabase Cloud PostgreSQL.
    Protects against Render Free Tier ephemeral SQLite wipes after redeploys AND expired user JWTs.
    """
    if not user_id:
        return []
    params = {
        "user_id": f"eq.{user_id}",
        "order": "created_at.desc",
        "limit": "50",
    }
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            # 1. Try with user JWT first if provided
            if user_jwt:
                headers = _get_auth_headers(user_jwt)
                resp = await client.get(
                    f"{settings.SUPABASE_URL}/rest/v1/documents",
                    headers=headers,
                    params=params,
                )
                if resp.status_code == 200:
                    data = resp.json()
                    if isinstance(data, list) and len(data) > 0:
                        return data

            # 2. Fallback to server-side SUPABASE_SECRET_KEY (strictly filtered by user_id=eq.<user_id>)
            # Handles expired JWTs after app updates/restarts or strict RLS policies
            admin_headers = _get_auth_headers(None)
            resp2 = await client.get(
                f"{settings.SUPABASE_URL}/rest/v1/documents",
                headers=admin_headers,
                params=params,
            )
            if resp2.status_code == 200:
                data2 = resp2.json()
                if isinstance(data2, list):
                    return data2
    except Exception as e:
        logger.debug(f"Supabase fetch_documents skipped: {e}")
    return []


async def fetch_document_by_id_from_supabase(document_id: str, user_jwt: str | None = None) -> dict | None:
    """Fetches a single document from Supabase Cloud if missing in ephemeral local SQLite."""
    try:
        headers = _get_auth_headers(user_jwt)
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(
                f"{settings.SUPABASE_URL}/rest/v1/documents",
                headers=headers,
                params={"id": f"eq.{document_id}", "limit": "1"},
            )
            if resp.status_code == 200:
                rows = resp.json()
                if isinstance(rows, list) and rows:
                    return rows[0]
    except Exception as e:
        logger.debug(f"Supabase fetch_document_by_id skipped: {e}")
    return None

