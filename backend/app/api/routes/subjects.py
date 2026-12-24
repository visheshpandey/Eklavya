"""Subjects, their units and exam dates: GET /api/subjects, POST/PATCH/DELETE /api/subjects/{id}, units, a file's subject, the profile."""
from fastapi import APIRouter

from app import auth, db
from app.api.schemas import DocumentSubject, ProfileChange, SubjectChange, SubjectCreate, TopicUnit, UnitName
from app.services import study_plan, subjects

router = APIRouter()


@router.get("/api/subjects")
def list_subjects(user_id: int = auth.CurrentUser):
    return subjects.overview(user_id)


@router.post("/api/subjects")
def create_subject(req: SubjectCreate, user_id: int = auth.CurrentUser):
    subjects.new_subject(user_id, req.name, req.exam_date)
    return subjects.overview(user_id)


@router.patch("/api/subjects/{subject_id}")
def change_subject(subject_id: int, req: SubjectChange, user_id: int = auth.CurrentUser):
    subjects.update_subject(user_id, subject_id, req.model_dump(exclude_unset=True))
    return subjects.overview(user_id)


@router.delete("/api/subjects/{subject_id}")
def delete_subject(subject_id: int, user_id: int = auth.CurrentUser):
    subjects.delete_subject(user_id, subject_id)
    return subjects.overview(user_id)


@router.post("/api/subjects/{subject_id}/units")
def add_unit(subject_id: int, req: UnitName, user_id: int = auth.CurrentUser):
    subjects.add_unit(user_id, subject_id, req.name)
    return subjects.overview(user_id)


@router.patch("/api/units/{unit_id}")
def rename_unit(unit_id: int, req: UnitName, user_id: int = auth.CurrentUser):
    subjects.rename_unit(user_id, unit_id, req.name)
    return subjects.overview(user_id)


@router.delete("/api/units/{unit_id}")
def delete_unit(unit_id: int, user_id: int = auth.CurrentUser):
    subjects.delete_unit(user_id, unit_id)
    return subjects.overview(user_id)


@router.put("/api/topics/{topic_id}/unit")
def set_topic_unit(topic_id: int, req: TopicUnit, user_id: int = auth.CurrentUser):
    subjects.set_topic_unit(user_id, topic_id, req.unit_id)
    return subjects.overview(user_id)


@router.put("/api/documents/{document_id}/subject")
def move_document(document_id: int, req: DocumentSubject, user_id: int = auth.CurrentUser):
    subjects.move_document(user_id, document_id, req.subject_id)
    return subjects.overview(user_id)


@router.get("/api/profile")
def get_profile(user_id: int = auth.CurrentUser):
    row = db.one("SELECT name, email, course, semester, guest_since FROM users WHERE id = ?", (user_id,)) or {}
    guest = bool(row.get("guest_since")) or not row.get("email")
    return {"name": "" if guest and row.get("name") in ("Guest", "Demo student") else row.get("name") or "", "email": row.get("email"),
            "course": row.get("course") or "", "semester": row.get("semester") or "", "guest": guest}


@router.put("/api/profile")
def set_profile(req: ProfileChange, user_id: int = auth.CurrentUser):
    subjects.set_profile(user_id, req.course, req.semester)
    if req.name is not None and req.name.strip():
        db.execute("UPDATE users SET name = ? WHERE id = ?", (" ".join(req.name.split())[:60], user_id))
    if req.minutes_per_day is not None:
        db.execute("UPDATE users SET daily_study_minutes = ? WHERE id = ?", (req.minutes_per_day, user_id))
    return {"plan": study_plan.get_plan(user_id), **subjects.overview(user_id)}
