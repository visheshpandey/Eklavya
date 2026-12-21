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


@router.put("/api/profile")
def set_profile(req: ProfileChange, user_id: int = auth.CurrentUser):
    subjects.set_profile(user_id, req.course, req.semester)
    if req.minutes_per_day is not None:
        db.execute("UPDATE users SET daily_study_minutes = ? WHERE id = ?", (req.minutes_per_day, user_id))
    return {"plan": study_plan.get_plan(user_id), **subjects.overview(user_id)}
