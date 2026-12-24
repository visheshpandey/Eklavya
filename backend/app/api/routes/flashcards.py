"""Flashcards: GET /api/flashcards[?topic_id=], POST /api/flashcards/generate, GET /api/flashcards/due,
POST /api/flashcards/{id}/review (knew it / did not)."""
from fastapi import APIRouter

from app import auth
from fastapi.concurrency import run_in_threadpool

from app.agents import flashcards
from app.api.limits import limited
from app.api.schemas import CardSides, FlashcardReviewRequest, FlashcardsRequest, NewCard
from app.services.progress_data import local_today

router = APIRouter()


@router.get("/api/flashcards")
def list_cards(user_id: int = auth.CurrentUser, topic_id: int | None = None):
    return {"cards": flashcards.cards_for(user_id, topic_id)}


@router.post("/api/flashcards/generate")
async def generate_cards(req: FlashcardsRequest, user_id: int = auth.CurrentUser, _: None = limited("generate")):
    # calls Gemini (blocking): keep it off the event loop that also serves the voice WebSocket
    return {"cards": await run_in_threadpool(flashcards.generate, user_id, req.topic_id)}


@router.get("/api/flashcards/due")
def due(user_id: int = auth.CurrentUser):
    return {"cards": flashcards.due_cards(user_id, local_today())}


@router.post("/api/flashcards/{card_id}/review")
def review(card_id: int, req: FlashcardReviewRequest, user_id: int = auth.CurrentUser):
    return flashcards.review(user_id, card_id, req.knew, local_today(), req.hard)


@router.post("/api/flashcards/reset")
def reset(user_id: int = auth.CurrentUser):
    return flashcards.reset_deck(user_id, local_today())


@router.post("/api/flashcards")
def add_card(req: NewCard, user_id: int = auth.CurrentUser):
    return {"cards": flashcards.add_card(user_id, req.topic_id, req.front, req.back)}


@router.put("/api/flashcards/{card_id}")
def edit_card(card_id: int, req: CardSides, user_id: int = auth.CurrentUser):
    return {"cards": flashcards.edit_card(user_id, card_id, req.front, req.back)}


@router.delete("/api/flashcards/{card_id}")
def delete_card(card_id: int, user_id: int = auth.CurrentUser):
    return {"cards": flashcards.delete_card(user_id, card_id)}
