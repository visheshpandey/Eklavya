"""Search everything, download my data, and (guests) delete my data: GET /api/search, GET /api/me/export, POST /api/me/erase."""
from fastapi import APIRouter

from app import accounts, auth, db
from app.errors import BadRequestError
from app.services import find, my_data

router = APIRouter()


@router.get("/api/search")
def search(q: str = "", user_id: int = auth.CurrentUser):
    return find.everything(user_id, q)


@router.get("/api/me/export")
def export(user_id: int = auth.CurrentUser):
    return my_data.export(user_id)


@router.post("/api/me/erase")
def erase(user_id: int = auth.CurrentUser):
    """A guest deletes everything at once. An account is deleted with its password instead (POST /api/auth/delete)."""
    if not db.is_guest(user_id) or user_id == auth.settings.demo_user_id:
        raise BadRequestError("Use \"Delete my account\" for a signed-in account.")
    accounts.erase_user(user_id)
    return {"deleted": True}
