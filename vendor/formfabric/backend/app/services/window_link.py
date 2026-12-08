import hashlib
import hmac
import json
import os
import secrets
import urllib.request
from pathlib import Path

from app.core import config

FILE_NAME = "window-link.json"
KEY_HEADER = "x-ffb-link"
NONCE_HEADER = "x-ffb-link-nonce"
KEY = secrets.token_urlsafe(32)
ROUTE = "/api/mcp/permit"
SPARE_SECONDS = 15.0
NO_WINDOW = (
    "The formfabric window is not open, so nobody can approve a change from this agent and the change was not made. "
    "Read-only tools still work. Ask the person to open formfabric and allow agents there, then retry."
)
NO_ANSWER = (
    "The formfabric window did not answer the request to approve this change, so it was not made. "
    "Read-only tools still work. Ask the person to check the formfabric window, then retry."
)
_DIRECT = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def _path() -> Path:
    return config.data_dir() / FILE_NAME


def _read() -> dict:
    try:
        found = json.loads(_path().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return found if isinstance(found, dict) else {}


def publish(port: int) -> None:
    path = _path()
    fresh = path.with_name(f"{FILE_NAME}.{os.getpid()}")
    handle = os.open(fresh, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(handle, "w", encoding="utf-8") as out:
        json.dump({"pid": os.getpid(), "port": port, "key": KEY}, out)
    os.replace(fresh, path)


def withdraw() -> None:
    if _read().get("pid") != os.getpid():
        return
    try:
        _path().unlink()
    except OSError:
        return


def _sign(key: str, message: str) -> str:
    return hmac.new(key.encode("utf-8"), message.encode("utf-8"), hashlib.sha256).hexdigest()


def asking(key: str, nonce: str) -> str:
    return _sign(key, f"ask\n{nonce}")


def key_ok(given: str, nonce: str) -> bool:
    return 16 <= len(nonce) <= 64 and hmac.compare_digest(given.encode("utf-8"), asking(KEY, nonce).encode("utf-8"))


def proof(key: str, nonce: str, allowed: bool) -> str:
    return _sign(key, f"verdict\n{nonce}\n{'allow' if allowed else 'refuse'}")


def ask(tool: str, wait: float) -> str | None:
    found = _read()
    port, key = found.get("port"), found.get("key")
    if not isinstance(port, int) or isinstance(port, bool) or not 0 < port < 65536 or not isinstance(key, str) or not key:
        return NO_WINDOW
    nonce = secrets.token_urlsafe(18)
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}{ROUTE}",
        data=json.dumps({"tool": tool, "nonce": nonce}).encode("utf-8"),
        headers={"content-type": "application/json", KEY_HEADER: asking(key, nonce), NONCE_HEADER: nonce},
        method="POST",
    )
    try:
        with _DIRECT.open(request, timeout=wait) as response:
            body = json.loads(response.read())
    except TimeoutError:
        return NO_ANSWER
    except (OSError, ValueError):
        return NO_WINDOW
    if not isinstance(body, dict):
        return NO_WINDOW
    refusal = body.get("refusal")
    allowed = refusal is None
    if not hmac.compare_digest(str(body.get("proof", "")).encode("utf-8"), proof(key, nonce, allowed).encode("utf-8")):
        return NO_WINDOW
    return None if allowed else str(refusal)
