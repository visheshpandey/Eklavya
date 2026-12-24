"""My Twin (find the mistakes) and Real case (talk the chapter as a person)."""
from fastapi import APIRouter
from pydantic import BaseModel, Field

from app import auth
from app.agents import cases, twin
from app.api.limits import limited

router = APIRouter()


class TopicPick(BaseModel):
    topic_id: int


class TwinFix(BaseModel):
    line: int
    fix: str = Field(min_length=1, max_length=600)


class CaseLine(BaseModel):
    text: str = Field(min_length=1, max_length=800)
    language: str = "hinglish"


@router.post("/api/twin")
def new_twin(req: TopicPick, user_id: int = auth.CurrentUser, _: None = limited("generate")):
    return twin.make(user_id, req.topic_id)


@router.post("/api/twin/{twin_id}/check")
def check_twin(twin_id: int, req: TwinFix, user_id: int = auth.CurrentUser, _: None = limited("ask")):
    return twin.check(user_id, twin_id, req.line, req.fix)


@router.post("/api/twin/{twin_id}/reveal")
def reveal_twin(twin_id: int, user_id: int = auth.CurrentUser):
    return twin.reveal(user_id, twin_id)


@router.post("/api/cases")
def new_case(req: TopicPick, user_id: int = auth.CurrentUser, _: None = limited("generate")):
    return cases.public(cases.make(user_id, req.topic_id))


@router.post("/api/cases/{case_id}/say")
def say(case_id: int, req: CaseLine, user_id: int = auth.CurrentUser, _: None = limited("ask")):
    return cases.say(user_id, case_id, req.text, req.language)


@router.post("/api/cases/{case_id}/finish")
def finish(case_id: int, user_id: int = auth.CurrentUser):
    return cases.finish(user_id, case_id)
