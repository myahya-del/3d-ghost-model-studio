from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.core.window_guard import require_window, require_window_read
from app.services import engine

router = APIRouter()


class Call(BaseModel):
    name: str = Field(max_length=120)
    args: dict[str, Any] = Field(default_factory=dict)


def _guard() -> None:
    if not engine.available():
        raise HTTPException(status_code=503, detail=engine.UNAVAILABLE)


@router.get("/catalogue")
def catalogue() -> dict:
    _guard()
    return engine.catalogue()


@router.post("/dispatch", dependencies=[Depends(require_window)])
def dispatch(call: Call) -> dict:
    _guard()
    return engine.dispatch(call.name, call.args)


@router.post("/export-glb", dependencies=[Depends(require_window)])
def export_glb(options: dict[str, Any]):
    from pathlib import Path
    from tempfile import TemporaryDirectory

    from fastapi.responses import FileResponse
    from starlette.background import BackgroundTask

    from app.core import config

    _guard()
    workspace = TemporaryDirectory(prefix="glb-export-", dir=config.data_dir())
    target = Path(workspace.name) / "Garment.glb"
    try:
        reply = engine.dispatch("export.run", {**options, "format": "glb", "path": str(target)})
        if not reply.get("ok"):
            raise HTTPException(status_code=422, detail=reply["error"]["message"])
        if not target.is_file():
            raise HTTPException(status_code=500, detail="FormFabric did not create a GLB file.")
    except BaseException:
        workspace.cleanup()
        raise
    return FileResponse(target, media_type="model/gltf-binary", filename="Garment.glb",
                        background=BackgroundTask(workspace.cleanup))


@router.get("/stream", dependencies=[Depends(require_window_read)])
def stream() -> dict:
    _guard()
    return engine.stream_info()
