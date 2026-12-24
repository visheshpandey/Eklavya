"""POST /api/upload-document: read a PDF, PowerPoint, Word, Markdown or text file (scanned pages are read by Gemini), a photo
of notes, or pasted text; chunk it, extract topics. POST /api/import-link: notes from a YouTube video or a web article."""
from fastapi import APIRouter, File, Form, UploadFile
from fastapi.concurrency import run_in_threadpool

from app import auth
from app.agents.document_intelligence import ingest_document
from app.api.schemas import LinkRequest, Rename
from app.config import settings
from app.domain.pdf import Page
from app.errors import BadRequestError, PayloadTooLargeError
from app.services.documents import delete_document, rename_document
from app.services.file_reader import read_upload
from app.services.links import notes_from_link

router = APIRouter()
MIN_TOPIC_CHARS = 3
MAX_PASTE_CHARS = 400_000   # what a pasted box can hold: about a 150-page book


@router.post("/api/upload-document")
async def upload_document(file: UploadFile = File(None), text: str = Form(None), subject_id: int = Form(None), user_id: int = auth.CurrentUser):
    if file is not None:
        raw = await file.read()
        if len(raw) > settings.max_upload_mb * 1024 * 1024:
            raise PayloadTooLargeError(f"File is larger than {settings.max_upload_mb} MB.")
        name = file.filename or "notes"
        read = await run_in_threadpool(read_upload, name, raw)   # parsing is CPU-bound and Gemini reads block: keep both off the event loop
        pages, notices, metadata_title = read.pages, read.notices, read.title
    elif text and text.strip():
        name, notices, metadata_title = "pasted-notes.txt", [], None
        pages = [Page(None, text[:MAX_PASTE_CHARS].strip())]
    else:
        raise BadRequestError("Upload a file or paste some text.")
    content = "\n\n".join(page.text for page in pages if page.text.strip())
    if len(content.strip()) < MIN_TOPIC_CHARS:   # one word is a whole topic: "Paging" is enough
        raise BadRequestError("Could not read enough text from this.")
    # ingest calls Gemini (blocking): keep it off the event loop that also serves the voice WebSocket
    extra = {"metadata_title": metadata_title} if metadata_title else {}
    return await run_in_threadpool(lambda: ingest_document(user_id, name, content, pages=pages, notices=notices, subject_id=subject_id, **extra))


@router.delete("/api/documents/{document_id}")
def remove_document(document_id: int, user_id: int = auth.CurrentUser):
    delete_document(user_id, document_id)
    return {"deleted": document_id}


@router.post("/api/import-link")
async def import_link(req: LinkRequest, user_id: int = auth.CurrentUser):
    name, content = await run_in_threadpool(notes_from_link, req.url)   # fetching and Gemini both block
    return await run_in_threadpool(lambda: ingest_document(user_id, name, content, url=req.url, subject_id=req.subject_id))


@router.put("/api/documents/{document_id}")
def rename(document_id: int, req: Rename, user_id: int = auth.CurrentUser):
    return {"id": document_id, "name": rename_document(user_id, document_id, req.name)}
