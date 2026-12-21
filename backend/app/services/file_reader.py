"""Turn an uploaded file into pages of text.

Typed files are read directly (``domain/pdf.py``). Anything that is a picture is read by Gemini: a photographed page,
a scanned PDF, and the scanned pages inside a PDF that is otherwise typed (each is copied into a small PDF first, so
a 100-page file never goes to Gemini in one piece).
"""
import logging
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field

from app.ai.gemini import IMAGE_TYPES, read_image, read_pdf
from app.domain import pdf
from app.domain.pdf import BLANK_PAGE_CHARS, Page
from app.errors import BadRequestError, LLMError

log = logging.getLogger(__name__)

MIN_TEXT_CHARS = 50     # below this, a photo or a scanned PDF was not read properly
MAX_PICTURE_PAGES = 60  # scanned pages read per file (the free server and Gemini both have limits)
PAGES_PER_READ = 5      # pages in one small PDF sent to Gemini
READ_WORKERS = 3


@dataclass
class FileText:
    pages: list[Page]
    notices: list[str] = field(default_factory=list)
    title: str | None = None

    @property
    def text(self) -> str:
        return pdf.join_pages(self.pages)


def read_upload(name: str, raw: bytes) -> FileText:
    """Read an uploaded file. Raises BadRequestError / LLMError with a message the student can act on."""
    lower = name.lower()
    image_type = IMAGE_TYPES.get(lower.rsplit(".", 1)[-1]) if "." in lower else None
    if image_type:   # a photographed page: Gemini writes out its text
        content = read_image(raw, image_type)
        if len(content.strip()) < MIN_TEXT_CHARS:
            raise BadRequestError("Could not read study notes in this photo. Try a sharper, well-lit photo of the page.")
        return FileText([Page(None, content)])
    pages = pdf.extract_pages(name, raw)
    if not lower.endswith(".pdf"):
        return FileText(pages)
    result = FileText(pages, title=pdf.pdf_title(raw))
    pictures = [page.number for page in pages if page.picture]
    if not pictures and sum(len(page.text) for page in pages) < MIN_TEXT_CHARS:   # no text layer and nothing marked as an image: try every empty page
        pictures = [page.number for page in pages if len(page.text) < BLANK_PAGE_CHARS]
    if pictures:
        _fill_pictures(raw, result, pictures)
    if len(result.text.strip()) < MIN_TEXT_CHARS:
        raise BadRequestError("Could not read study notes in this PDF. Try clearer scans, or photos of the pages.")
    return result


def _fill_pictures(raw: bytes, result: FileText, numbers: list[int]) -> None:
    """Read the picture-only pages with Gemini and put their text into `result.pages`."""
    if len(numbers) > MAX_PICTURE_PAGES:
        result.notices.append(f"Only the first {MAX_PICTURE_PAGES} scanned pages were read. Add the rest as a separate file.")
        numbers = numbers[:MAX_PICTURE_PAGES]
    batches = [numbers[i:i + PAGES_PER_READ] for i in range(0, len(numbers), PAGES_PER_READ)]

    def one(batch):
        try:
            return pdf.split_marked_pages(read_pdf(pdf.pdf_with_pages(raw, batch), len(batch)), batch), None
        except LLMError as exc:
            return {}, exc
    with ThreadPoolExecutor(READ_WORKERS) as pool:
        results = list(pool.map(one, batches))
    found, failed = {}, [error for _, error in results if error]
    for part, _ in results:
        found.update(part)
    if failed and not found and len(failed) == len(results):
        if len(result.text.strip()) < MIN_TEXT_CHARS:   # a fully scanned file that could not be read at all
            raise failed[0]
    result.pages = [Page(page.number, found[page.number], False) if page.number in found else page for page in result.pages]
    if found:
        result.notices.append(f"{len(found)} scanned {'page was' if len(found) == 1 else 'pages were'} read from pictures. Check the topics look right.")
    if failed:
        skipped = sum(len(batch) for batch, (_, error) in zip(batches, results) if error)
        result.notices.append(f"{skipped} scanned {'page' if skipped == 1 else 'pages'} could not be read just now and {'was' if skipped == 1 else 'were'} left out.")
