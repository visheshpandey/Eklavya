"""Past lessons: GET /api/lessons, GET/DELETE /api/lessons/{id}, GET /api/voice/minutes-left."""
from fastapi import APIRouter

from app import auth
from app.agents import lesson_notes
from app.services import voice_limit

router = APIRouter()


@router.get("/api/lessons")
def lessons(user_id: int = auth.CurrentUser):
    return {"lessons": lesson_notes.listing(user_id)}


@router.get("/api/lessons/{note_id}")
def lesson(note_id: int, user_id: int = auth.CurrentUser):
    return lesson_notes.detail(user_id, note_id)


@router.delete("/api/lessons/{note_id}")
def delete_lesson(note_id: int, user_id: int = auth.CurrentUser):
    lesson_notes.remove(user_id, note_id)
    return {"ok": True}


@router.get("/api/voice/minutes-left")
def minutes_left(user_id: int = auth.CurrentUser):
    return {"minutes_left": int(voice_limit.minutes_left(user_id)), "daily_minutes": voice_limit.settings.daily_voice_minutes}
