"""The study record (/api/study-time): the timer's finished stretches, time added by hand, today and this week, the diary and
the weekly report. No AI is used, so there is no per-minute limit."""
from fastapi import APIRouter

from app import auth
from app.api.schemas import StudyByHand, StudyChange, StudyGoal, StudySync
from app.services import study_time

router = APIRouter()


@router.get("/api/study-time")
def summary(user_id: int = auth.CurrentUser):
    return study_time.summary(user_id)


@router.post("/api/study-time")
def sync(req: StudySync, user_id: int = auth.CurrentUser):
    out = study_time.sync(user_id, [s.model_dump() for s in req.stretches], req.now)
    if req.live is not None:
        study_time.set_live(user_id, req.live)
    return out


@router.post("/api/study-time/by-hand")
def add_by_hand(req: StudyByHand, user_id: int = auth.CurrentUser):
    study_time.add_by_hand(user_id, req.day, req.minutes, req.subject_id, req.topic_id)
    return study_time.summary(user_id)


@router.put("/api/study-time/goal")
def set_goal(req: StudyGoal, user_id: int = auth.CurrentUser):
    study_time.set_goal(user_id, req.minutes)
    return study_time.summary(user_id)


@router.get("/api/study-time/month")
def month(month: str, user_id: int = auth.CurrentUser):
    return study_time.month(user_id, month)


@router.get("/api/study-time/day")
def day(day: str, user_id: int = auth.CurrentUser):
    return study_time.day_entries(user_id, day)


@router.get("/api/study-time/week")
def week(start: str | None = None, user_id: int = auth.CurrentUser):
    return study_time.week_report(user_id, start)


@router.put("/api/study-time/{entry_id}")
def change(entry_id: int, req: StudyChange, user_id: int = auth.CurrentUser):
    study_time.change(user_id, entry_id, req.minutes)
    return {"changed": entry_id}


@router.delete("/api/study-time/{entry_id}")
def delete(entry_id: int, user_id: int = auth.CurrentUser):
    study_time.delete(user_id, entry_id)
    return {"deleted": entry_id}
