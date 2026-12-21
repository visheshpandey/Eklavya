"""The files students really have: PowerPoint, Word, Markdown, pasted text, and PDFs with scanned pages in them."""
import io

import conftest  # noqa: F401  (isolated DB before the app is imported)
import pdfplumber
import pytest

from app import accounts, auth, db
from app.ai import gemini
from app.domain import retrieval
from app.domain.pdf import extract_pages, pdf_with_pages, split_marked_pages
from app.services import file_reader
from main import app  # noqa: F401
from tests.test_live import client

TYPED = "Normalization removes redundancy from tables and keeps data consistent."


def make_pdf(kinds):
    """A real PDF: 'image' = a page that is only a picture (like a scan), anything else = a page typed with that text."""
    count = len(kinds)
    kids = " ".join(f"{5 + 2 * i} 0 R" for i in range(count))
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>", f"<< /Type /Pages /Kids [{kids}] /Count {count} >>".encode(),
               b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
               b"<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 1 >>\nstream\n\x80\nendstream"]
    for i, kind in enumerate(kinds):
        stream = b"q 200 0 0 200 50 500 cm /Im1 Do Q" if kind == "image" else f"BT /F1 12 Tf 50 750 Td ({kind}) Tj ET".encode()
        objects.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents {6 + 2 * i} 0 R "
                       "/Resources << /Font << /F1 3 0 R >> /XObject << /Im1 4 0 R >> >> >>".encode())
        objects.append(b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream")
    out, offsets = b"%PDF-1.4\n", []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n".encode() + body + b"\nendobj\n"
    table = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode() + b"".join(f"{o:010d} 00000 n \n".encode() for o in offsets)
    return out + f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{table}\n%%EOF".encode()


def make_pptx():
    from pptx import Presentation
    from pptx.util import Inches
    deck = Presentation()
    first = deck.slides.add_slide(deck.slide_layouts[1])
    first.shapes.title.text = "Normal forms"
    first.placeholders[1].text_frame.text = "1NF removes repeating groups\n2NF removes partial dependency"
    first.notes_slide.notes_text_frame.text = "Remember the keys example"
    second = deck.slides.add_slide(deck.slide_layouts[5])
    second.shapes.title.text = "Keys"
    table = second.shapes.add_table(2, 2, Inches(1), Inches(2), Inches(6), Inches(1.5)).table
    for row, values in enumerate((("Key", "Meaning"), ("Primary", "Unique row id"))):
        for column, value in enumerate(values):
            table.cell(row, column).text = value
    out = io.BytesIO()
    deck.save(out)
    return out.getvalue()


def make_docx():
    import docx
    document = docx.Document()
    document.add_heading("Transactions", level=1)
    document.add_paragraph("A transaction is a unit of work that must be atomic, consistent, isolated and durable.")
    table = document.add_table(rows=2, cols=2)
    for row, values in enumerate((("Property", "Meaning"), ("Atomic", "All or nothing"))):
        for column, value in enumerate(values):
            table.cell(row, column).text = value
    out = io.BytesIO()
    document.save(out)
    return out.getvalue()


@pytest.fixture()
def student():
    token = client.post("/api/guest").json()["token"]
    yield {"Authorization": f"Bearer {token}"}, auth.read_token(token)
    accounts.erase_user(auth.read_token(token))


@pytest.fixture()
def topics(monkeypatch):
    """Gemini names topics after the first words of the notes it is shown; everything else it is asked fails (titles are optional)."""
    prompts = []

    def fake(system, prompt, *args, **kwargs):
        if '"topics"' not in prompt:
            return {"success": False, "error": "not needed"}   # the optional title request
        prompts.append(prompt)
        return {"success": True, "data": {"topics": [f"Topic {len(prompts)}.{i}" for i in range(3)]}}
    monkeypatch.setattr(gemini, "call_llm_json", fake)
    return prompts


def upload(headers, name, raw, mime="application/octet-stream"):
    return client.post("/api/upload-document", files={"file": (name, raw, mime)}, headers=headers)


# ---- reading each kind of file

def test_a_powerpoint_is_read_slide_by_slide_with_tables_and_speaker_notes():
    pages = extract_pages("deck.pptx", make_pptx())
    assert [p.number for p in pages] == [1, 2]
    assert "Normal forms" in pages[0].text and "2NF removes partial dependency" in pages[0].text and "Remember the keys example" in pages[0].text
    assert "Primary | Unique row id" in pages[1].text and pages[1].text.startswith("Keys")


def test_a_word_file_keeps_headings_paragraphs_and_tables():
    (page,) = extract_pages("notes.docx", make_docx())
    assert page.number is None
    assert page.text.startswith("Transactions") and "atomic, consistent" in page.text and "Atomic | All or nothing" in page.text


def test_markdown_headings_become_plain_headings():
    (page,) = extract_pages("notes.md", b"# Indexing\n\nA B-tree keeps keys sorted for fast search.\n\n## Hashing\n\nA hash index maps keys to buckets.")
    assert "#" not in page.text and "Indexing" in page.text and "Hashing" in page.text


@pytest.mark.parametrize("name, message", [("old.ppt", ".pptx"), ("old.doc", ".docx"), ("movie.mp4", "supported")])
def test_files_that_cannot_be_read_say_what_to_do(student, name, message):
    reply = upload(student[0], name, b"junk")
    assert reply.status_code == 400 and message in reply.json()["error"]


@pytest.mark.parametrize("name", ["broken.pptx", "broken.docx", "broken.pdf"])
def test_a_damaged_file_is_a_clear_error_not_a_crash(student, name):
    reply = upload(student[0], name, b"this is not a real file")
    assert reply.status_code == 400 and "could not be read" in reply.json()["error"]


# ---- the whole journey: upload, topics, pages

def test_uploading_a_powerpoint_files_each_chunk_under_its_slide(student, topics):
    headers, user_id = student
    result = upload(headers, "dbms-unit2.pptx", make_pptx()).json()
    assert result["status"] == "processed" and len(result["topics_found"]) == 3
    pages = {row["page"] for row in db.query("SELECT page FROM chunks WHERE document_id = ?", (result["document_id"],))}
    assert pages == {1, 2}
    hit = retrieval.retrieve(result["document_id"], "partial dependency 2NF")[0]
    assert hit["page"] == 1


def test_uploading_word_and_markdown_and_pasted_text(student, topics):
    headers, _ = student
    assert upload(headers, "transactions.docx", make_docx()).json()["status"] == "processed"
    assert upload(headers, "indexing.md", b"# Indexing\n\nA B-tree keeps keys sorted for fast search in a database.").json()["status"] == "processed"
    pasted = client.post("/api/upload-document", data={"text": "Deadlock needs four conditions: mutual exclusion, hold and wait, no preemption and circular wait."}, headers=headers)
    assert pasted.status_code == 200 and pasted.json()["status"] == "processed"
    assert client.post("/api/upload-document", data={"text": "   "}, headers=headers).status_code == 400


# ---- scanned pages inside a PDF

class FakeEyes:
    """Stands in for Gemini reading page pictures: remembers how many pages each small PDF had."""
    def __init__(self, monkeypatch):
        self.sizes = []
        monkeypatch.setattr(file_reader, "read_pdf", self)

    def __call__(self, data, pages=1):
        with pdfplumber.open(io.BytesIO(data)) as small:
            self.sizes.append(len(small.pages))
        assert len(small.pages) == pages
        if pages == 1:
            return "Handwritten words about the scanned page."
        return "\n".join(f"### Page {k}\nHandwritten words about scanned page {k} of this part." for k in range(1, pages + 1))


def test_scanned_pages_inside_a_typed_pdf_are_read_and_keep_their_page_numbers(monkeypatch):
    eyes = FakeEyes(monkeypatch)
    read = file_reader.read_upload("mixed.pdf", make_pdf([TYPED, "image", "image", TYPED]))
    assert eyes.sizes == [2]                                   # one small PDF with just the two pictures
    assert [(p.number, p.text.startswith("Handwritten")) for p in read.pages] == [(1, False), (2, True), (3, True), (4, False)]
    assert "scanned page 1" in read.pages[1].text and "scanned page 2" in read.pages[2].text
    assert any("2 scanned pages" in note for note in read.notices)


def test_a_fully_scanned_pdf_is_read_in_small_parts_and_a_huge_one_is_cut_with_a_notice(monkeypatch):
    eyes = FakeEyes(monkeypatch)
    read = file_reader.read_upload("scan.pdf", make_pdf(["image"] * 65))
    assert sorted(eyes.sizes) == [5] * 12                      # 60 pages, five at a time
    assert sum(1 for p in read.pages if p.text) == 60
    assert any("first 60 scanned pages" in note for note in read.notices)


def test_pages_from_a_small_pdf_go_back_to_their_own_numbers():
    assert split_marked_pages("### Page 1\nalpha\n### Page 2\nbeta", [7, 9]) == {7: "alpha", 9: "beta"}
    assert split_marked_pages("no markers at all", [7, 9]) == {7: "no markers at all"}
    assert split_marked_pages("", [7]) == {}


def test_a_subset_pdf_has_only_the_pages_asked_for():
    with pdfplumber.open(io.BytesIO(pdf_with_pages(make_pdf([TYPED, "image", "image"]), [1, 3]))) as small:
        assert len(small.pages) == 2 and "Normalization" in small.pages[0].extract_text() and not small.pages[1].extract_text()


def test_when_gemini_cannot_read_the_scans_a_typed_pdf_still_uploads_with_a_notice(monkeypatch):
    def down(data, pages=1):
        raise file_reader.LLMError("busy")
    monkeypatch.setattr(file_reader, "read_pdf", down)
    read = file_reader.read_upload("mixed.pdf", make_pdf([TYPED, "image"]))
    assert read.pages[0].text and any("could not be read just now" in note for note in read.notices)


def test_a_scan_nobody_can_read_is_an_error(monkeypatch):
    def down(data, pages=1):
        raise file_reader.LLMError("busy")
    monkeypatch.setattr(file_reader, "read_pdf", down)
    with pytest.raises(file_reader.LLMError):
        file_reader.read_upload("scan.pdf", make_pdf(["image"]))


# ---- topics from the whole file

def test_topics_come_from_every_part_of_a_long_file_and_a_huge_one_says_it_was_cut(student, topics):
    headers, _ = student
    paragraph = ("Relational algebra selects and projects rows. " * 22).strip()          # about 1,000 characters
    three_parts = "\n\n".join([paragraph] * 150)                                         # about 150k characters: three windows
    result = client.post("/api/upload-document", data={"text": three_parts}, headers=headers).json()
    assert len(topics) == 3 and len(result["topics_found"]) == 9 and result["notices"] == []
    topics.clear()
    huge = "\n\n".join([paragraph] * 400)                                                # about 400k characters: more than five windows
    result = client.post("/api/upload-document", data={"text": huge}, headers=headers).json()
    assert len(topics) == 5 and any("very long" in note for note in result["notices"])


def test_slides_are_not_turned_into_one_topic_per_bullet(student, topics):
    headers, _ = student
    upload(headers, "deck.pptx", make_pptx())
    upload(headers, "notes.md", b"# Indexing\n\nA B-tree keeps keys sorted for fast search in a database.")
    assert "--- Slide 1 ---" in topics[0] and "Never make a topic out of a bullet line" in topics[0]   # the deck is told it is slides, and each slide is labelled
    assert "Never make a topic out of a bullet line" not in topics[1]   # other files are not
