from __future__ import annotations

from difflib import get_close_matches

from .common import AssistError, choice, phrase_hits, words
from .fabric_data import FABRICS as _ROWS, FIELDS, USES as _USES

FABRICS = {row[0]: dict(zip(FIELDS, row)) for row in _ROWS}
USES = {u[0]: {"id": u[0], "label": u[1], "keywords": u[2], "fabrics": u[3], "note": u[4]} for u in _USES}

BUDGETS = ("low", "medium", "high")
CARES = ("machine", "gentle", "hand", "dry")
STRETCH = ("none", "low", "medium", "high")
DRAPES = ("crisp", "medium", "fluid")
CARE_WORDS = {"machine": "Machine wash", "gentle": "Gentle machine wash, cool", "hand": "Hand wash, cool", "dry": "Dry clean"}
LEVEL = {"none": 0, "low": 1, "medium": 2, "high": 3}


def fabric_card(fid: str) -> dict:
    f = FABRICS[fid]
    lo, hi = f["gsm"]
    return {
        "id": fid,
        "name": f["name"],
        "fibre": f["fibre"],
        "weight": f"{lo} to {hi} g/m2" if hi else "sold by the hide, about 0.8 to 1.2 mm thick",
        "stretch": f["stretch"],
        "drape": f["drape"],
        "breathability": f["breath"],
        "warmth": f["warmth"],
        "care": CARE_WORDS[f["care"]],
        "cost": f["cost"],
        "sustainability": f["eco"],
        "preset": f["preset"],
        "why": f["why"],
    }


def _match(text: str) -> list[tuple[str, int]]:
    scored = []
    for uid, use in USES.items():
        hits = phrase_hits(text, use["keywords"]) + (2 if uid in words(text) or uid.replace("_", " ") in (text or "").lower() else 0)
        if hits:
            scored.append((uid, hits))
    return sorted(scored, key=lambda s: -s[1])


def recommend_fabric(text="", budget=None, care=None, stretch=None, drape=None, eco=False, top=3) -> dict:
    budget = choice(budget, "budget", BUDGETS, None)
    care = choice(care, "care", CARES, None)
    stretch = choice(stretch, "stretch", STRETCH, None)
    drape = choice(drape, "drape", DRAPES, None)
    try:
        top = int(top)
    except (TypeError, ValueError):
        raise AssistError("top must be a whole number") from None
    if not 1 <= top <= 10:
        raise AssistError("top must be between 1 and 10")
    text = str(text or "").strip()
    if len(text) > 500:
        raise AssistError("describe the use in 500 characters or fewer")
    matches = _match(text)
    if not matches and not any((budget, care, stretch, drape, eco)):
        near = get_close_matches(text.lower(), [k for u in USES.values() for k in u["keywords"]], n=5, cutoff=0.5)
        return {"tool": "fabric", "query": text, "matched": [], "picks": [], "suggestions": near or list(USES)[:12], "note": "Nothing matched; try one of the suggestions, or describe the season, occasion or garment."}
    score: dict[str, float] = {}
    reasons: dict[str, list[str]] = {}
    for uid, hits in matches[:4]:
        for rank, fid in enumerate(USES[uid]["fabrics"]):
            score[fid] = score.get(fid, 0) + hits * (5 - rank)
            reasons.setdefault(fid, []).append(USES[uid]["label"])
    pool = list(score) if score else list(FABRICS)
    for fid in pool:
        f = FABRICS[fid]
        s = score.get(fid, 0)
        if budget and BUDGETS.index(f["cost"]) > BUDGETS.index(budget):
            s -= 6
        if care and CARES.index(f["care"]) > CARES.index(care):
            s -= 6
        if stretch and LEVEL[f["stretch"]] < LEVEL[stretch]:
            s -= 6
        if drape and f["drape"] != drape:
            s -= 3
        if eco:
            s += (f["eco"] - 2) * 3
        score[fid] = s
    fitting = {fid for fid in pool if _fits(FABRICS[fid], budget, care, stretch, drape)}
    ranked = sorted(pool, key=lambda fid: (fid not in fitting, -score[fid], fid))
    picks = []
    for fid in ranked[:top]:
        card = fabric_card(fid)
        card["for"] = reasons.get(fid, [])
        card["fits_filters"] = _fits(FABRICS[fid], budget, care, stretch, drape)
        picks.append(card)
    used = [USES[uid] for uid, _ in matches[:4]]
    return {
        "tool": "fabric",
        "query": text,
        "matched": [{"id": u["id"], "label": u["label"], "note": u["note"]} for u in used],
        "filters": {k: v for k, v in (("budget", budget), ("care", care), ("stretch", stretch), ("drape", drape), ("eco", bool(eco))) if v},
        "picks": picks,
        "also_consider": [FABRICS[f]["name"] for f in ranked[top:top + 4]],
    }


def _fits(f: dict, budget, care, stretch, drape) -> bool:
    if budget and BUDGETS.index(f["cost"]) > BUDGETS.index(budget):
        return False
    if care and CARES.index(f["care"]) > CARES.index(care):
        return False
    if stretch and LEVEL[f["stretch"]] < LEVEL[stretch]:
        return False
    return not (drape and f["drape"] != drape)


def list_uses() -> list[dict]:
    return [{"id": u["id"], "label": u["label"]} for u in USES.values()]
