"""
DocuGraph AI – Quiz Router
Generates and serves multiple-choice questions for personal review.
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.db.database import get_db
from app.models.quiz import QuizQuestion
from app.schemas.quiz import QuizResponse, QuizGenerateRequest
from app.services.quiz_service import generate_quiz_for_document

router = APIRouter()


@router.get("/{document_id}", response_model=QuizResponse)
async def get_quiz(document_id: str, db: AsyncSession = Depends(get_db)):
    """Retrieve existing quiz questions for a document, or auto-generate from document content."""
    try:
        questions = await generate_quiz_for_document(db, document_id, num_questions=5)
        return QuizResponse(document_id=document_id, questions=questions)
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        raise HTTPException(status_code=503, detail=f"Failed to generate quiz: {str(e)}")


@router.post("/generate", response_model=QuizResponse)
async def generate_quiz(req: QuizGenerateRequest, db: AsyncSession = Depends(get_db)):
    """Generate fresh AI questions strictly from the document using Gemini Structured JSON."""
    try:
        questions = await generate_quiz_for_document(
            db, req.document_id, req.num_questions, force_regenerate=True
        )
        return QuizResponse(document_id=req.document_id, questions=questions)
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        raise HTTPException(status_code=503, detail=f"Failed to generate quiz: {str(e)}")
