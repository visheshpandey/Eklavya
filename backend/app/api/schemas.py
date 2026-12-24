"""Request bodies for the JSON endpoints. Validation errors are answered by ``app.errors`` (HTTP 422)."""
from pydantic import BaseModel, Field

from app.config import settings

DEMO_USER = settings.demo_user_id   # bodies still accept user_id for older clients, but the server ignores it: see app.auth


class TutorAskRequest(BaseModel):
    user_id: int = DEMO_USER
    question: str = Field(min_length=1, max_length=2000)
    language: str = "hinglish"  # english | hindi | hinglish
    subject: str | None = None
    document_id: int | None = None
    subject_id: int | None = None   # ask about one subject only


class QuizGenerateRequest(BaseModel):
    user_id: int = DEMO_USER
    topic_id: int
    count: int = Field(default=5, ge=1, le=20)
    difficulty: str = "Medium"


class QuizSubmitRequest(BaseModel):
    user_id: int = DEMO_USER
    question_id: int
    student_answer: str = Field(min_length=1, max_length=500)
    confidence: float | None = Field(default=None, ge=0, le=1)  # None = use the latest voice tone signal


class MissionRequest(BaseModel):
    user_id: int = DEMO_USER


class PlanRequest(BaseModel):
    user_id: int = DEMO_USER
    exam_date: str = Field(min_length=10, max_length=10)        # YYYY-MM-DD
    minutes_per_day: int = Field(default=30, ge=15, le=240)


class FlashcardsRequest(BaseModel):
    user_id: int = DEMO_USER
    topic_id: int


class SignupRequest(BaseModel):
    name: str = Field(default="", max_length=80)
    email: str = Field(max_length=200)
    password: str = Field(max_length=200)


class LoginRequest(BaseModel):
    email: str = Field(max_length=200)
    password: str = Field(max_length=200)
    bring_guest: bool = False   # signing in to an existing account: also bring the notes this browser's guest made


class GoogleRequest(BaseModel):
    credential: str = Field(min_length=10, max_length=5000)   # the ID token from Google's sign-in button
    bring_guest: bool = False   # an existing Google account: bring the guest's notes too (a new account always gets them)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(default="", max_length=200)
    new_password: str = Field(max_length=200)


class ForgotRequest(BaseModel):
    email: str = Field(max_length=200)


class ResetRequest(BaseModel):
    token: str = Field(min_length=10, max_length=200)
    password: str = Field(max_length=200)


class DeleteAccountRequest(BaseModel):
    password: str = Field(default="", max_length=200)
    confirm: str = Field(default="", max_length=200)   # Google-only accounts type their email instead


class FlashcardReviewRequest(BaseModel):
    knew: bool
    hard: bool = False   # "Hard": not forgotten, but back one box (ignored when knew is true)


class LinkRequest(BaseModel):
    url: str = Field(min_length=8, max_length=2000)
    subject_id: int | None = None


class SubjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    exam_date: str | None = Field(default=None, max_length=10)


class SubjectChange(BaseModel):
    name: str | None = Field(default=None, max_length=80)
    exam_date: str | None = Field(default=None, max_length=10)   # "" clears the date
    pattern: str | None = Field(default=None, max_length=200)


class UnitName(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class TopicUnit(BaseModel):
    unit_id: int | None = None


class DocumentSubject(BaseModel):
    subject_id: int


class CardSides(BaseModel):
    front: str = Field(min_length=1, max_length=1000)
    back: str = Field(min_length=1, max_length=1000)


class NewCard(CardSides):
    topic_id: int


class Rename(BaseModel):
    name: str = Field(min_length=1, max_length=160)


class ProfileChange(BaseModel):
    name: str | None = Field(default=None, max_length=60)
    course: str = Field(default="", max_length=60)
    semester: str = Field(default="", max_length=20)
    field: str | None = Field(default=None, max_length=20)   # None keeps it, "" goes back to guessing
    likes: str | None = Field(default=None, max_length=80)
    minutes_per_day: int | None = Field(default=None, ge=15, le=240)


class PushSubscription(BaseModel):
    endpoint: str = Field(min_length=10, max_length=2000)
    keys: dict


class ReminderSettings(BaseModel):
    push: bool | None = None
    email: bool | None = None


class MockExamStart(BaseModel):
    count: int = Field(default=10, ge=3, le=30)
    minutes: int = Field(default=15, ge=3, le=90)
    subject_id: int | None = None   # a paper on one subject only


class MockExamSubmit(BaseModel):
    answers: dict[str, str] = Field(default_factory=dict)   # question position -> chosen letter; missing = unanswered


class GroupCreate(BaseModel):
    name: str = Field(min_length=1, max_length=60)


class GroupJoin(BaseModel):
    code: str = Field(min_length=4, max_length=20)


class GroupShare(BaseModel):
    document_id: int


class ChallengeCreate(BaseModel):
    topic_id: int


class ChallengePlay(BaseModel):
    answers: dict[str, str] = Field(default_factory=dict)
    seconds: int = Field(default=0, ge=0, le=36000)


class WrittenNew(BaseModel):
    topic_id: int
    marks: int = 5


class WrittenAnswer(BaseModel):
    answer: str = Field(max_length=8000)
    via: str = Field(default="typed", max_length=10)
    seconds: int | None = Field(default=None, ge=0, le=36000)   # time spent writing, for the study record


class WrittenPaper(BaseModel):
    subject_id: int
    pattern: list[list[int]] = Field(default=[[5, 2], [3, 5]], max_length=6)   # [[how many, marks each], ...]


class PaperText(BaseModel):
    subject_id: int
    text: str = Field(min_length=30, max_length=400_000)
    title: str = Field(default="", max_length=80)


class ReportProblem(BaseModel):
    kind: str = Field(max_length=20)       # question | marks | answer | other
    ref_id: int | None = None
    message: str = Field(default="", max_length=1000)


class CramRequest(BaseModel):
    hours: float = Field(gt=0, le=16)
    subject_id: int | None = None


class StudyStretch(BaseModel):
    id: str = Field(min_length=1, max_length=40)   # made by the phone, so a stretch sent twice is saved once
    start: str = Field(max_length=40)
    end: str = Field(max_length=40)
    subject_id: int | None = None
    topic_id: int | None = None


class StudySync(BaseModel):
    now: str = Field(default="", max_length=40)   # the phone's clock, to put a wrong one right
    stretches: list[StudyStretch] = Field(default_factory=list, max_length=200)
    live: bool | None = None   # the timer is running (True) or not (False); None: no news


class StudyByHand(BaseModel):
    day: str = Field(max_length=10)
    minutes: int = Field(ge=1, le=720)
    subject_id: int | None = None
    topic_id: int | None = None


class StudyChange(BaseModel):
    minutes: int = Field(ge=1, le=720)


class StudyGoal(BaseModel):
    minutes: int = Field(ge=15, le=960)


class ShareHours(BaseModel):
    on: bool
