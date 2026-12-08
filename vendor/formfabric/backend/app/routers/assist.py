from fastapi import APIRouter, Body, HTTPException

from app.services import assist

router = APIRouter()
ROUTES = {"size": "assist_size", "chart": "assist_size_chart", "fabric": "assist_fabric", "pattern": "assist_pattern", "yardage": "assist_yardage"}


@router.get("/assist")
def catalogue() -> dict:
    return assist.catalogue()


@router.post("/assist/{tool}")
def run(tool: str, args: dict = Body(default_factory=dict)) -> dict:
    name = ROUTES.get(tool)
    if name is None:
        raise HTTPException(status_code=404, detail=f"No assistant tool named {tool}; the tools are {', '.join(ROUTES)}")
    reply = assist.dispatch(name, args)
    if not reply["ok"]:
        raise HTTPException(status_code=400, detail=reply["error"]["message"])
    return reply["result"]
