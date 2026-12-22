"""POST /api/tutor/ask: grounded text answer (the typed counterpart of the voice tutor)."""
from fastapi import APIRouter

from app import auth
from app.agents import voice_tutor
from app.api.limits import limited
from app.api.schemas import TutorAskRequest
from app.services import subjects

router = APIRouter()


@router.post("/api/tutor/ask")
def tutor_ask(req: TutorAskRequest, user_id: int = auth.CurrentUser, _: None = limited("ask")):
    document_id = req.document_id
    if req.subject_id is not None:   # one file of the subject is enough: a file's search covers its whole subject
        document_id = subjects.first_file(user_id, req.subject_id)
    return voice_tutor.ask(user_id, req.question, req.language, document_id)
