"""
DocuGraph AI – Quiz Service
Generates high-yield academic multiple-choice questions strictly grounded in the selected document's
actual content (SQLite chunks -> Shared Study Groups -> Supabase Cloud -> client summary fallback).
Never serves unrelated hardcoded demo questions.
"""
import json
import logging
import re
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, delete
from app.models.document import Document, DocumentChunk
from app.models.quiz import QuizQuestion
from app.services.gemini_service import generate_json
from app.services.supabase_service import fetch_document_by_id_from_supabase

logger = logging.getLogger(__name__)

# Signatures of old hardcoded off-topic fallback questions that must never be served again
_LEGACY_FAKE_MARKERS = (
    "Khi áp dụng phương pháp GraphRAG",
    "Frame Throttling (2.5 FPS / 400ms)",
    "Theo nguyên tắc Clean Architecture và Offline-First",
    "Phương pháp ôn tập chủ động (Active Recall)",
    "Mục tiêu chính của việc tóm tắt tài liệu học tập là gì?",
    "Hệ thống DocuGraph AI kết hợp Đồ thị tri thức",
)


def _is_legacy_fake_question(q_text: str, doc_title: str) -> bool:
    text = (q_text or "").strip()
    title_low = (doc_title or "").lower()
    for marker in _LEGACY_FAKE_MARKERS:
        if marker in text:
            # Only allow if the textbook itself is explicitly about that topic
            if "clean architecture" in title_low or "graphrag" in title_low or "ml kit" in title_low:
                return False
            return True
    return False


async def _resolve_document_content_for_quiz(
    db: AsyncSession,
    document_id: str,
    fallback_title: str | None = None,
    fallback_content: str | None = None,
) -> tuple[str, str]:
    """
    Resolve (title, context_text) strictly from the selected document:
      1. SQLite Document + DocumentChunk
      2. Shared Study Groups (LIVE_GROUPS)
      3. Supabase Cloud (secret key fallback so Render redeploy / shared docs still work)
      4. Client-provided fallback_content (e.g. offline/shared summary)
    """
    doc_title = (fallback_title or "").strip()
    parts: list[str] = []

    # 1. SQLite Document + Chunks
    try:
        doc_res = await db.execute(select(Document).where(Document.id == document_id))
        doc = doc_res.scalar_one_or_none()
        if doc:
            if doc.title and doc.title.strip():
                doc_title = doc.title.strip()
            stmt = (
                select(DocumentChunk)
                .where(DocumentChunk.document_id == document_id)
                .order_by(DocumentChunk.chunk_index.asc())
                .limit(12)
            )
            chunks = list((await db.execute(stmt)).scalars().all())
            if chunks:
                parts.append("\n".join(c.content.strip() for c in chunks if c.content and c.content.strip()))
            if doc.summary_detailed and doc.summary_detailed.strip():
                parts.append(f"[Tóm tắt chi tiết]\n{doc.summary_detailed.strip()}")
            if doc.summary_tldr and doc.summary_tldr.strip():
                parts.append(f"[Tóm tắt ngắn]\n{doc.summary_tldr.strip()}")
    except Exception as e:
        logger.debug(f"SQLite lookup skipped for quiz {document_id}: {e}")

    # 2. Shared Study Groups (LIVE_GROUPS)
    if not parts:
        try:
            from app.api.routes.groups import LIVE_GROUPS

            for grp in LIVE_GROUPS.values():
                for res in grp.get("resources", []):
                    if str(res.get("id")) == str(document_id):
                        if not doc_title and res.get("title"):
                            doc_title = str(res["title"]).strip()
                        det = (res.get("summaryDetailed") or "").strip()
                        tldr = (res.get("summaryTldr") or "").strip()
                        if det:
                            parts.append(f"[Tóm tắt chi tiết]\n{det}")
                        if tldr and tldr != det:
                            parts.append(f"[Tóm tắt ngắn]\n{tldr}")
                        break
                if parts:
                    break
        except Exception as e:
            logger.debug(f"LIVE_GROUPS lookup skipped for quiz {document_id}: {e}")

    # 3. Supabase Cloud (handles Render ephemeral SQLite wipes & other members' shared docs)
    if not parts:
        try:
            sb_row = await fetch_document_by_id_from_supabase(document_id, user_jwt=None)
            if sb_row:
                if not doc_title and sb_row.get("title"):
                    doc_title = str(sb_row["title"]).strip()
                det = (sb_row.get("summary_detailed") or "").strip()
                tldr = (sb_row.get("summary_tldr") or "").strip()
                if det:
                    parts.append(f"[Tóm tắt chi tiết]\n{det}")
                if tldr and tldr != det:
                    parts.append(f"[Tóm tắt ngắn]\n{tldr}")
        except Exception as e:
            logger.debug(f"Supabase lookup skipped for quiz {document_id}: {e}")

    # 4. Client-provided document_content fallback
    if not parts and fallback_content and fallback_content.strip():
        parts.append(fallback_content.strip())

    doc_title = doc_title or "Tài liệu học tập"
    context_text = "\n\n".join(p for p in parts if p).strip()[:9000]
    return doc_title, context_text


def _parse_quiz_json(raw_json: str) -> list[dict] | None:
    if not raw_json or not raw_json.strip():
        return None
    cleaned = raw_json.strip()
    # Strip markdown code fences if model wrapped output
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)

    parsed = None
    try:
        parsed = json.loads(cleaned)
    except Exception:
        # Try extracting the outermost JSON array
        match = re.search(r"\[[\s\S]*\]", cleaned)
        if match:
            try:
                parsed = json.loads(match.group(0))
            except Exception:
                return None

    if isinstance(parsed, dict):
        for key in ("questions", "quiz", "items", "data"):
            if isinstance(parsed.get(key), list):
                parsed = parsed[key]
                break

    if not isinstance(parsed, list):
        return None

    valid_items: list[dict] = []
    for item in parsed:
        if not isinstance(item, dict):
            continue
        q = str(item.get("question") or "").strip()
        a = str(item.get("option_a") or item.get("A") or "").strip()
        b = str(item.get("option_b") or item.get("B") or "").strip()
        c = str(item.get("option_c") or item.get("C") or "").strip()
        d = str(item.get("option_d") or item.get("D") or "").strip()
        corr = str(item.get("correct_option") or "A").strip().upper()[:1]
        if corr not in ("A", "B", "C", "D"):
            corr = "A"
        expl = str(item.get("explanation") or "").strip()
        if q and a and b and c and d:
            valid_items.append(
                {
                    "question": q,
                    "option_a": a,
                    "option_b": b,
                    "option_c": c,
                    "option_d": d,
                    "correct_option": corr,
                    "explanation": expl,
                }
            )
    return valid_items or None


async def generate_quiz_for_document(
    db: AsyncSession,
    document_id: str,
    num_questions: int = 5,
    document_title: str | None = None,
    document_content: str | None = None,
    force_regenerate: bool = False,
) -> list[QuizQuestion]:
    """Generate and persist quiz questions strictly from the selected document's content."""
    doc_title, context_text = await _resolve_document_content_for_quiz(
        db,
        document_id,
        fallback_title=document_title,
        fallback_content=document_content,
    )

    # Check if valid (non-fake) questions already exist for this document
    if not force_regenerate:
        existing_stmt = select(QuizQuestion).where(QuizQuestion.document_id == document_id)
        existing_res = await db.execute(existing_stmt)
        existing_questions = list(existing_res.scalars().all())
        has_fake = any(_is_legacy_fake_question(q.question, doc_title) for q in existing_questions)
        if has_fake:
            # Purge stale fake questions saved by previous versions
            await db.execute(delete(QuizQuestion).where(QuizQuestion.document_id == document_id))
            await db.commit()
        elif len(existing_questions) >= num_questions:
            return existing_questions[:num_questions]

    if not context_text or len(context_text) < 25:
        raise ValueError(
            f"Không tìm thấy nội dung của tài liệu \"{doc_title}\" để sinh câu hỏi trắc nghiệm. "
            "Vui lòng tải lại tài liệu hoặc mở bản tóm tắt trước khi tạo đề."
        )

    prompt = f"""Bạn là giảng viên đại học đang ra đề kiểm tra trắc nghiệm từ BỘ GIÁO TRÌNH / TÀI LIỆU dưới đây.

TIÊU ĐỀ TÀI LIỆU: {doc_title}

NỘI DUNG GIÁO TRÌNH:
{context_text}

YÊU CẦU BẮT BUỘC:
1. Tạo đúng {num_questions} câu hỏi trắc nghiệm bằng tiếng Việt, mỗi câu có 4 phương án A, B, C, D.
2. 100% câu hỏi, đáp án đúng và giải thích PHẢI dựa trực tiếp vào kiến thức có trong NỘI DUNG GIÁO TRÌNH ở trên.
3. TUYỆT ĐỐI KHÔNG tự bịa câu hỏi ngoài lề (không hỏi về ứng dụng DocuGraph, GraphRAG, ML Kit, Active Recall, Clean Architecture... trừ khi giáo trình thực sự viết về chủ đề đó).
4. Phân bổ đều đáp án đúng giữa A, B, C, D (không dồn hết vào đáp án A).
5. Các phương án nhiễu phải hợp lý, cùng chủ đề với giáo trình.
6. Chỉ trả về đúng mảng JSON hợp lệ theo định dạng sau (không kèm giải thích ngoài JSON):
[
  {{
    "question": "Nội dung câu hỏi bám sát giáo trình?",
    "option_a": "Phương án A",
    "option_b": "Phương án B",
    "option_c": "Phương án C",
    "option_d": "Phương án D",
    "correct_option": "B",
    "explanation": "Giải thích ngắn gọn dựa đúng trên nội dung giáo trình"
  }}
]
"""

    data: list[dict] | None = None
    last_err: Exception | None = None
    for _ in range(2):
        try:
            raw_json = await generate_json(prompt)
            parsed = _parse_quiz_json(raw_json)
            if parsed and len(parsed) > 0:
                data = parsed[:num_questions]
                break
        except Exception as e:
            last_err = e
            logger.warning(f"Gemini quiz generation attempt failed for {document_id}: {e}")

    if not data:
        raise RuntimeError(
            f"AI tạm thời chưa thể sinh câu hỏi từ giáo trình \"{doc_title}\" ({last_err or 'empty response'}). "
            "Vui lòng thử bấm lại sau vài giây."
        )

    # Clear old partial questions if any, then persist newly generated textbook questions
    try:
        await db.execute(delete(QuizQuestion).where(QuizQuestion.document_id == document_id))
        created_questions: list[QuizQuestion] = []
        for item in data:
            q = QuizQuestion(
                document_id=document_id,
                question=item["question"],
                option_a=item["option_a"],
                option_b=item["option_b"],
                option_c=item["option_c"],
                option_d=item["option_d"],
                correct_option=item["correct_option"],
                explanation=item["explanation"],
            )
            db.add(q)
            created_questions.append(q)

        await db.commit()
        for q in created_questions:
            await db.refresh(q)
        return created_questions
    except Exception as db_err:
        # Even if local SQLite has FK/write issues for a Supabase-only doc, still return real AI questions!
        logger.warning(f"Quiz DB persist skipped (returning in-memory AI questions): {db_err}")
        await db.rollback()
        return [
            QuizQuestion(
                document_id=document_id,
                question=item["question"],
                option_a=item["option_a"],
                option_b=item["option_b"],
                option_c=item["option_c"],
                option_d=item["option_d"],
                correct_option=item["correct_option"],
                explanation=item["explanation"],
            )
            for item in data
        ]
