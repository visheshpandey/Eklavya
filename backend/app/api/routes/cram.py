"""Night before the exam: POST /api/cram (the hour-by-hour plan) and GET /api/revision-sheets/{subject_id} (one-page sheets)."""
from fastapi import APIRouter

from app import auth
from app.agents import revision_sheet
from app.api.limits import limited
from app.api.schemas import CramRequest
from app.services import cram

router = APIRouter()


@router.post("/api/cram")
def make_plan(req: CramRequest, user_id: int = auth.CurrentUser):
    return cram.cram_plan(user_id, req.hours, req.subject_id)


@router.get("/api/revision-sheets/{subject_id}")
def sheets(subject_id: int, user_id: int = auth.CurrentUser, _: None = limited("generate")):
    return revision_sheet.sheets(user_id, subject_id)
