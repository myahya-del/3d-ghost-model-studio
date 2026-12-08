import sys
from pathlib import Path

_SOURCE = Path(__file__).resolve().parents[3] / "python"
if (_SOURCE / "formfabric" / "assist").is_dir() and str(_SOURCE) not in sys.path:
    sys.path.append(str(_SOURCE))

from formfabric.assist import tools as _tools  # noqa: E402
from formfabric.assist.common import AssistError  # noqa: E402

NAMES = _tools.NAMES


def tools() -> list[dict]:
    return [{"name": t["name"], "title": t["title"], "description": t["description"], "inputSchema": t["inputSchema"], "annotations": _tools.READ_ONLY} for t in _tools.TOOLS]


def dispatch(name: str, args: dict) -> dict:
    try:
        return {"ok": True, "result": _tools.call(name, args)}
    except AssistError as exc:
        return {"ok": False, "error": {"code": "bad_args", "message": str(exc)}}


def catalogue() -> dict:
    return _tools.catalogue("all")
