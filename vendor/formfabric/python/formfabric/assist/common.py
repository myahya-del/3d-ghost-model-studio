from __future__ import annotations

import math
import re
from difflib import get_close_matches

INCH = 2.54
UNITS = ("cm", "in")


class AssistError(ValueError):
    pass


def number(value, name: str, low: float, high: float, unit: str = "cm") -> float | None:
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        raise AssistError(f"{name} must be a number")
    try:
        v = float(value)
    except (TypeError, ValueError):
        raise AssistError(f"{name} must be a number, not {value!r}") from None
    if not math.isfinite(v):
        raise AssistError(f"{name} must be a finite number")
    if unit == "in":
        v *= INCH
    if not low <= v <= high:
        shown = f"{low:g} to {high:g} cm" if unit != "kg" else f"{low:g} to {high:g} kg"
        raise AssistError(f"{name} must be within {shown}")
    return v


def choice(value, name: str, allowed, default=None):
    if value is None or value == "":
        return default
    key = str(value).strip().lower().replace(" ", "_").replace("-", "_")
    table = {str(a).lower().replace("-", "_"): a for a in allowed}
    if key in table:
        return table[key]
    near = get_close_matches(key, list(table), n=3, cutoff=0.6)
    hint = f"; did you mean {', '.join(table[n] for n in near)}?" if near else f"; choose from {', '.join(str(a) for a in allowed)}"
    raise AssistError(f"{name} {value!r} is not known{hint}")


def unit_of(value) -> str:
    return choice(value, "unit", UNITS, "cm")


def shown_length(cm: float, unit: str, digits: int = 1) -> str:
    if unit == "in":
        return f"{cm / INCH:.{digits}f} in"
    return f"{cm:.{digits}f} cm"


def words(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", (text or "").lower())


def phrase_hits(text: str, phrases) -> int:
    toks = words(text)
    joined = " " + " ".join(toks) + " "
    stems = {t.rstrip("s") for t in toks}
    hits = 0
    for p in phrases:
        p = p.lower()
        if " " in p:
            hits += 2 if f" {p} " in joined else 0
        elif p in toks or p.rstrip("s") in stems:
            hits += 1
    return hits
