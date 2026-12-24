"""GET, PUT (rename) and DELETE /api/topics/{topic_id}."""
from fastapi import APIRouter

from app import auth
from app.api.schemas import Rename
from app.services.documents import remove_topic, rename_topic
from app.services.topics import topic_detail

router = APIRouter()


@router.get("/api/topics/{topic_id}")
def get_topic(topic_id: int, user_id: int = auth.CurrentUser):
    return topic_detail(topic_id, user_id)


@router.put("/api/topics/{topic_id}")
def rename(topic_id: int, req: Rename, user_id: int = auth.CurrentUser):
    return {"id": topic_id, "name": rename_topic(user_id, topic_id, req.name)}


@router.delete("/api/topics/{topic_id}")
def remove(topic_id: int, user_id: int = auth.CurrentUser):
    remove_topic(user_id, topic_id)
    return {"deleted": topic_id}
