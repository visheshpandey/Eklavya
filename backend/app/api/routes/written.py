"""Written exam practice: old papers, written questions, marking, photo answers and "Report a problem"."""
from fastapi import APIRouter, File, Form, UploadFile
from fastapi.concurrency import run_in_threadpool

from app import auth, db
from app.agents import papers, written
from app.ai import gemini
from app.api.limits import limited
from app.api.schemas import PaperText, ReportProblem, WrittenAnswer, WrittenNew, WrittenPaper
from app.config import settings
from app.errors import BadRequestError
from app.services import file_reader

router = APIRouter()


@router.post("/api/papers/upload")
async def upload_paper(file: UploadFile = File(...), subject_id: int = Form(...), user_id: int = auth.CurrentUser, _: None = limited("generate")):
    raw = await file.read()
    if len(raw) > settings.max_upload_mb * 1024 * 1024:
        raise BadRequestError(f"That file is too big. The limit is {settings.max_upload_mb} MB.")
    def work():
        text = "\n\n".join(p.text for p in file_reader.read_upload(file.filename or "paper", raw).pages)
        return papers.add_paper(user_id, subject_id, text, (file.filename or "").rsplit(".", 1)[0])
    return await run_in_threadpool(work)


@router.post("/api/papers/text")
def paper_text(req: PaperText, user_id: int = auth.CurrentUser, _: None = limited("generate")):
    return papers.add_paper(user_id, req.subject_id, req.text, req.title)


@router.get("/api/papers/{subject_id}")
def paper_analysis(subject_id: int, user_id: int = auth.CurrentUser):
    return papers.analysis(user_id, subject_id)


@router.delete("/api/papers/item/{paper_id}")
def remove_paper(paper_id: int, user_id: int = auth.CurrentUser):
    papers.delete_paper(user_id, paper_id)
    return {"ok": True}


@router.post("/api/written/question")
def new_question(req: WrittenNew, user_id: int = auth.CurrentUser, _: None = limited("generate")):
    return written.new_question(user_id, req.topic_id, req.marks)


@router.post("/api/written/paper")
def make_paper(req: WrittenPaper, user_id: int = auth.CurrentUser, _: None = limited("generate")):
    return written.paper(user_id, req.subject_id, req.pattern)


@router.post("/api/written/{question_id}/answer")
def answer(question_id: int, req: WrittenAnswer, user_id: int = auth.CurrentUser, _: None = limited("generate")):
    return written.mark(user_id, question_id, req.answer, req.via, req.seconds)


@router.post("/api/written/read-photo")
async def read_photo(file: UploadFile = File(...), user_id: int = auth.CurrentUser, _: None = limited("generate")):
    """The handwriting copied as it is written (not corrected): the student checks the text before it is marked."""
    ext = (file.filename or "").lower().rsplit(".", 1)[-1]
    mime = gemini.IMAGE_TYPES.get(ext) or (file.content_type if (file.content_type or "").startswith("image/") else None)
    if not mime:
        raise BadRequestError("Send a photo (JPG, PNG or WebP).")
    raw = await file.read()
    if len(raw) > settings.max_upload_mb * 1024 * 1024:
        raise BadRequestError("That photo is too big.")
    text = await run_in_threadpool(gemini.read_handwriting, raw, mime)
    return {"text": text}


@router.post("/api/reports")
def report(req: ReportProblem, user_id: int = auth.CurrentUser):
    db.execute("INSERT INTO reports (user_id, kind, ref_id, message) VALUES (?, ?, ?, ?)", (user_id, req.kind, req.ref_id, req.message.strip()))
    return {"ok": True}
