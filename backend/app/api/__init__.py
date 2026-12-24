"""HTTP/WebSocket layer. Handlers stay thin: validate input, call an agent or service, return the result."""
from fastapi import APIRouter

from app.api.routes import (admin, auth, badges, dashboard, demo, documents, doubts, feedback, flashcards, groups, lessons, live, missions, mock_exam, plan, quiz, cram, mine, practice, reminders, study_time, subjects, today, topics, written,
                            tutor, voice_ws)

router = APIRouter()
for _module in (admin, auth, reminders, doubts, mock_exam, badges, groups, documents, feedback, tutor, quiz, missions, dashboard, topics, demo, today, plan, subjects, written, lessons, cram, flashcards, live, study_time, mine, practice, voice_ws):
    router.include_router(_module.router)
