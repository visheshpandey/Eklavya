"""POST /api/tutor/ask: grounded text answer (the typed counterpart of the voice tutor); /ask-photo takes a photo of the doubt."""
from fastapi import APIRouter, File, Form, UploadFile
from fastapi.concurrency import run_in_threadpool

from app import auth
from app.agents import voice_tutor
from app.ai import gemini
from app.api.limits import limited
from app.api.schemas import TutorAskRequest
from app.config import settings
from app.errors import BadRequestError
from app.services import subjects

router = APIRouter()


@router.post("/api/tutor/ask")
def tutor_ask(req: TutorAskRequest, user_id: int = auth.CurrentUser, _: None = limited("ask")):
    document_id = req.document_id
    if req.subject_id is not None:   # one file of the subject is enough: a file's search covers its whole subject
        document_id = subjects.first_file(user_id, req.subject_id)
    return voice_tutor.ask(user_id, req.question, req.language, document_id)


@router.post("/api/tutor/ask-photo")
async def ask_photo(file: UploadFile = File(...), question: str = Form(""), language: str = Form("hinglish"),
                    user_id: int = auth.CurrentUser, _: None = limited("ask")):
    ext = (file.filename or "").lower().rsplit(".", 1)[-1]
    mime = gemini.IMAGE_TYPES.get(ext) or (file.content_type if (file.content_type or "").startswith("image/") else None)
    if not mime:
        raise BadRequestError("Send a photo (JPG, PNG or WebP).")
    raw = await file.read()
    if len(raw) > settings.max_upload_mb * 1024 * 1024:
        raise BadRequestError("That photo is too big.")

    def work():
        seen = gemini.read_image(raw, mime).strip()
        if not seen:
            raise BadRequestError("Could not read any question in this photo. Try a sharper, well-lit photo.")
        asked = "\n".join(x for x in (question.strip(), seen) if x)[:2000]
        return {**voice_tutor.ask(user_id, asked, language), "asked": asked}
    return await run_in_threadpool(work)
