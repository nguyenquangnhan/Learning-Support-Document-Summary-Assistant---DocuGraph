"""
DocuGraph AI – Graph & Mindmap Router
Serves Knowledge Graph and Hierarchical Mindmap data for Cytoscape.js canvas rendering.
Powered by Neo4j and Gemini Structured JSON extraction.
"""
from fastapi import APIRouter, Depends, Query, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.db.database import get_db
from app.models.document import Document, DocumentChunk
from app.schemas.graph import GraphResponse
from app.services.graph_service import (
    get_document_graph,
    get_document_mindmap,
    build_mindmap_and_graph_for_document,
)
from app.services.supabase_service import fetch_document_by_id_from_supabase

router = APIRouter()


async def _resolve_document_text_for_graph(
    db: AsyncSession, document_id: str, chunk_limit: int = 12
) -> tuple[str, str] | None:
    """Resolve (title, content_text) from SQLite -> Shared Study Groups -> Supabase Cloud."""
    doc_res = await db.execute(select(Document).where(Document.id == document_id))
    doc = doc_res.scalar_one_or_none()
    if doc:
        chunks_res = await db.execute(
            select(DocumentChunk).where(DocumentChunk.document_id == document_id).limit(chunk_limit)
        )
        chunks = list(chunks_res.scalars().all())
        text = (
            "\n".join([c.content for c in chunks])
            if chunks
            else (doc.summary_detailed or doc.summary_tldr or doc.title)
        )
        return doc.title, text

    # Fallback 2: Shared study group resources (cho phép thành viên xem Mindmap tài liệu người khác share)
    from app.api.routes.groups import LIVE_GROUPS

    for grp in LIVE_GROUPS.values():
        for res in grp.get("resources", []):
            if str(res.get("id")) == document_id:
                title = res.get("title") or "Tài liệu chia sẻ nhóm"
                text = (
                    (res.get("summaryDetailed") or "").strip()
                    or (res.get("summaryTldr") or "").strip()
                )
                if text:
                    return title, text

    # Fallback 3: Supabase Cloud (bằng secret key khi Render reset SQLite hoặc tài liệu của thành viên khác)
    sb_row = await fetch_document_by_id_from_supabase(document_id, user_jwt=None)
    if sb_row:
        title = sb_row.get("title") or "Tài liệu học tập"
        text = (
            (sb_row.get("summary_detailed") or "").strip()
            or (sb_row.get("summary_tldr") or "").strip()
            or title
        )
        return title, text

    return None


@router.get("/{document_id}", response_model=GraphResponse)
async def get_graph(
    document_id: str,
    mode: str = Query("graph", description="Mode: 'graph' for Concept Network or 'mindmap' for Hierarchical Tree"),
    db: AsyncSession = Depends(get_db),
):
    """Retrieve nodes and edges for Cytoscape.js interactive visualization (Graph or Mindmap)."""
    res = await get_document_graph(document_id, mode=mode)

    # If no nodes found yet, auto-generate from SQLite, shared group resource, or Supabase Cloud
    if not res.nodes:
        resolved = await _resolve_document_text_for_graph(db, document_id, chunk_limit=10)
        if resolved:
            title, text = resolved
            await build_mindmap_and_graph_for_document(document_id, title, text)
            res = await get_document_graph(document_id, mode=mode)

    return res


@router.get("/{document_id}/mindmap", response_model=GraphResponse)
async def get_mindmap(document_id: str, db: AsyncSession = Depends(get_db)):
    """Retrieve hierarchical mindmap tree for tree layout visualization."""
    return await get_graph(document_id, mode="mindmap", db=db)


@router.post("/{document_id}/generate", response_model=GraphResponse)
async def generate_graph_and_mindmap(
    document_id: str,
    mode: str = Query("mindmap", description="Mode to return after generation: 'mindmap' or 'graph'"),
    db: AsyncSession = Depends(get_db),
):
    """Trigger AI extraction to generate and save fresh Mindmap & Concept Graph into Neo4j."""
    resolved = await _resolve_document_text_for_graph(db, document_id, chunk_limit=15)
    if not resolved:
        raise HTTPException(status_code=404, detail="Không tìm thấy tài liệu")

    title, text = resolved
    await build_mindmap_and_graph_for_document(document_id, title, text)
    return await get_document_graph(document_id, mode=mode)
