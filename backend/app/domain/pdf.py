"""Plain-text extraction from uploaded study files: PDF, PowerPoint, Word, Markdown and TXT.

Files that have pages (a PDF, a slide deck) are read page by page, so a chunk can say "page 12". Reading never calls
the network: pages that are only pictures are reported (``Page.picture``) and read by Gemini elsewhere.
"""
import html
import io
import logging
import re
import threading
from typing import NamedTuple

import pdfplumber

from app.errors import BadRequestError

log = logging.getLogger(__name__)
_pdfium_lock = threading.Lock()   # PDFium is not thread-safe: pages are copied one small PDF at a time

SUPPORTED_EXTENSIONS = (".pdf", ".txt", ".md", ".pptx", ".docx")
UNSUPPORTED_MESSAGE = "Only PDF, PowerPoint (.pptx), Word (.docx), Markdown and text files are supported."
BLANK_PAGE_CHARS = 25   # a page with less text than this is a picture (a scan) or empty


class Page(NamedTuple):
    number: int | None   # 1-based page or slide number; None when the file has no pages (Word, text)
    text: str
    picture: bool = False   # a PDF page without text that has an image on it: a scan Gemini has to read


def clean_text(text: str) -> str:
    """Repair common PDF extraction glitches so the notes read naturally."""
    text = html.unescape(text)                              # "&amp;" -> "&"
    text = re.sub(r"[\uf000-\uf0ff]", "\u2022", text)          # Symbol-font bullets
    text = re.sub(r"(?<=\w)\ufffd(?=\w)", "'", text)         # broken apostrophes: "Arden\ufffds" -> "Arden's"
    text = text.replace("\ufffd", " ")
    return re.sub(r"[ \t]+", " ", text).strip()


def pdf_title(raw: bytes) -> str | None:
    """The title in a PDF's own metadata, if it has a real one."""
    try:
        with pdfplumber.open(io.BytesIO(raw)) as pdf:
            title = (pdf.metadata or {}).get("Title")
        return str(title).strip() or None if title else None
    except Exception:  # noqa: BLE001 - metadata is optional
        return None


def extract_pages(filename: str, raw: bytes) -> list[Page]:
    """The pages of an uploaded file with their text. Raises BadRequestError for unsupported or unreadable files."""
    name = (filename or "").lower()
    if name.endswith(".pdf"):
        return _pdf_pages(raw)
    if name.endswith(".pptx"):
        return _pptx_pages(raw)
    if name.endswith(".docx"):
        return [Page(None, clean_text(_docx_text(raw)))]
    if name.endswith(".md"):
        return [Page(None, clean_text(_markdown_text(raw.decode("utf-8-sig", errors="ignore"))))]
    if name.endswith(".txt"):
        return [Page(None, clean_text(raw.decode("utf-8-sig", errors="ignore")))]
    if name.endswith((".ppt", ".doc")):
        raise BadRequestError("Old Office files (.ppt, .doc) cannot be read. Save it as .pptx or .docx, or as a PDF, and add it again.")
    raise BadRequestError(UNSUPPORTED_MESSAGE)


def extract_text(filename: str, raw: bytes) -> str:
    """The whole text of an uploaded file (pages joined)."""
    return join_pages(extract_pages(filename, raw))


def join_pages(pages) -> str:
    return "\n\n".join(page.text for page in pages if page.text.strip())


def _pdf_pages(raw: bytes) -> list[Page]:
    pages = []
    try:
        with pdfplumber.open(io.BytesIO(raw)) as pdf:
            for number, page in enumerate(pdf.pages, start=1):
                text = clean_text(page.extract_text() or "")
                pages.append(Page(number, text, picture=len(text) < BLANK_PAGE_CHARS and bool(page.images)))
                for free in ("flush_cache", "close"):   # one page at a time in memory: the free server is small
                    getattr(page, free, lambda: None)()
    except Exception as exc:  # noqa: BLE001 - pdfplumber raises many unrelated types for bad files
        log.warning("Could not read PDF: %s", exc)
        raise BadRequestError("That PDF could not be read. Is it a valid, unprotected PDF?") from exc
    return pages


def _shapes(shapes):
    """Every shape on a slide, including those inside groups, top to bottom."""
    for shape in sorted(shapes, key=lambda s: (s.top or 0, s.left or 0)):
        if getattr(shape, "shapes", None) is not None and shape.shape_type == 6:   # 6 = a group of shapes
            yield from _shapes(shape.shapes)
        else:
            yield shape


def _pptx_pages(raw: bytes) -> list[Page]:
    from pptx import Presentation   # imported here: only this file type needs it
    try:
        deck = Presentation(io.BytesIO(raw))
        pages = []
        for number, slide in enumerate(deck.slides, start=1):
            title_shape = slide.shapes.title
            title = clean_text(title_shape.text_frame.text) if title_shape is not None and title_shape.has_text_frame else ""
            lines = []
            for shape in _shapes(slide.shapes):
                if title_shape is not None and shape.shape_id == title_shape.shape_id:
                    continue
                if getattr(shape, "has_text_frame", False) and shape.has_text_frame:
                    lines += [p.text.strip() for p in shape.text_frame.paragraphs if p.text.strip()]
                elif getattr(shape, "has_table", False) and shape.has_table:
                    lines += [" | ".join(cell.text.strip() for cell in row.cells) for row in shape.table.rows]
            notes = clean_text(slide.notes_slide.notes_text_frame.text) if slide.has_notes_slide and slide.notes_slide.notes_text_frame is not None else ""
            parts = [part for part in (title, clean_text("\n".join(lines)), notes) if part]
            pages.append(Page(number, "\n\n".join(parts)))
    except Exception as exc:  # noqa: BLE001 - python-pptx raises many unrelated types for bad files
        log.warning("Could not read PPTX: %s", exc)
        raise BadRequestError("That PowerPoint file could not be read. Is it a valid .pptx file?") from exc
    return pages


def _docx_text(raw: bytes) -> str:
    import docx   # imported here: only this file type needs it
    from docx.table import Table
    from docx.text.paragraph import Paragraph
    try:
        document = docx.Document(io.BytesIO(raw))
        blocks = []
        for child in document.element.body.iterchildren():
            if child.tag.endswith("}p"):
                paragraph = Paragraph(child, document)
                if paragraph.text.strip():
                    blocks.append(paragraph.text.strip())
            elif child.tag.endswith("}tbl"):
                table = Table(child, document)
                rows = [" | ".join(cell.text.strip() for cell in row.cells) for row in table.rows]
                if rows:
                    blocks.append("\n".join(rows))
    except Exception as exc:  # noqa: BLE001 - python-docx raises many unrelated types for bad files
        log.warning("Could not read DOCX: %s", exc)
        raise BadRequestError("That Word file could not be read. Is it a valid .docx file?") from exc
    return "\n\n".join(blocks)


def _markdown_text(text: str) -> str:
    """Markdown as plain notes: a heading line becomes its own paragraph without the # marks."""
    out = []
    for line in text.splitlines():
        heading = re.match(r"^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$", line)
        out.append(f"\n{heading.group(1)}\n" if heading else line)
    return "\n".join(out)


def pdf_with_pages(raw: bytes, numbers) -> bytes:
    """A small PDF holding only these pages (1-based) of the original, copied without drawing them."""
    import pypdfium2 as pdfium
    with _pdfium_lock:
        source = pdfium.PdfDocument(raw)
        try:
            target = pdfium.PdfDocument.new()
            try:
                target.import_pages(source, [number - 1 for number in numbers])
                out = io.BytesIO()
                target.save(out)
                return out.getvalue()
            finally:
                target.close()
        finally:
            source.close()


def split_marked_pages(text: str, numbers) -> dict[int, str]:
    """Gemini was asked to put '### Page k' before page k of a small PDF; map k back to the original page numbers.
    Without markers the whole text is attributed to the first page."""
    numbers = list(numbers)
    parts = re.split(r"^#{0,3}\s*Page\s+(\d+)\s*:?\s*$", text, flags=re.M | re.I)
    if len(parts) < 3:
        return {numbers[0]: text.strip()} if text.strip() else {}
    found = {}
    for marker, body in zip(parts[1::2], parts[2::2]):
        index = int(marker) - 1
        if 0 <= index < len(numbers) and body.strip():
            found[numbers[index]] = (found.get(numbers[index], "") + "\n" + body.strip()).strip()
    lead = parts[0].strip()
    if lead:
        found[numbers[0]] = (lead + "\n" + found.get(numbers[0], "")).strip()
    return found
