from __future__ import annotations

import re
from types import SimpleNamespace

from .common import INCH, AssistError, choice, number, phrase_hits, shown_length, unit_of, words
from .fabrics import FABRICS, USES, fabric_card
from .garment_data import GARMENTS as _GARMENTS, SLEEVES
from .sizes import KID_CHEST, KID_HEIGHTS, LETTERS, MEN_BANDS, WOMEN_BANDS

GARMENTS = {g["id"]: g for g in _GARMENTS}
WHO = ("women", "men", "kids")
FITS = ("slim", "regular", "relaxed")
EASE = {"slim": (5, 3, 2, 4), "regular": (10, 6, 4, 6), "relaxed": (18, 12, 8, 10)}
LEVELS = ("", "Beginner", "Easy", "Intermediate", "Advanced", "Expert")
CATEGORY_NAMES = {"top": "Tops", "outer": "Jackets and outerwear", "bottom": "Skirts and trousers", "dress": "Dresses", "ethnic": "Occasion and ethnic wear", "sleep": "Sleep and lounge", "kids": "Children", "accessory": "Accessories"}
KNIT_WORDS = ("jersey", "knit", "fleece", "terry", "spandex", "minky", "neoprene", "interlock", "pique", "modal")


def _mid(edges: tuple, i: int) -> float:
    return (edges[i] + edges[i + 1]) / 2


def body(who="women", size=None, height=None, chest=None, waist=None, hip=None, fit="regular", unit="cm") -> SimpleNamespace:
    who = choice(who, "who", WHO, "women")
    fit = choice(fit, "fit", FITS, "regular")
    height = number(height, "height", 50, 230, unit)
    chest = number(chest, "chest", 40, 200, unit)
    waist = number(waist, "waist", 35, 200, unit)
    hip = number(hip, "hip", 45, 210, unit)
    if who == "kids":
        height = height or 122.0
        i = min(range(len(KID_HEIGHTS)), key=lambda k: abs(KID_HEIGHTS[k] - height))
        chest = chest or float(KID_CHEST[i])
        waist = waist or chest * 0.95
        hip = hip or chest * 1.05
    else:
        bands = WOMEN_BANDS if who == "women" else MEN_BANDS
        upper = bands["bust"] if who == "women" else bands["chest"]
        idx = LETTERS.index(choice(size, "size", LETTERS, "M"))
        chest = chest or _mid(upper, idx)
        waist = waist or _mid(bands["waist"], idx)
        hip = hip or _mid(bands["hip"], idx)
        height = height or (165.0 if who == "women" else 176.0)
    ec, eh, ew, eu = EASE[fit]
    if who == "kids":
        ec, eh, ew, eu = ec * 0.8, eh * 0.8, ew * 0.8, eu * 0.8
    up = chest * 0.32
    return SimpleNamespace(
        who=who, fit=fit, hgt=height, chest=chest, waist=waist, hip=hip,
        C=chest + ec, W=waist + ew, H=hip + eh, U=up + eu,
        neck=chest * (0.40 if who == "men" else 0.37), shoulder=chest * (0.44 if who == "men" else 0.43),
        arm=height * 0.355, bl=height * 0.25, wf=height * 0.61, knee=height * 0.36, cd=hip * 0.27,
        len=0.0, sl=0.0,
    )


def find_garment(text: str) -> tuple[str | None, list[str]]:
    text = str(text or "")
    key = text.strip().lower().replace(" ", "_").replace("-", "_")
    if key in GARMENTS:
        return key, []
    best, top = None, 0
    for gid, g in GARMENTS.items():
        hits = phrase_hits(text, g["aliases"]) * 2 + phrase_hits(text, (g["name"].lower(),)) + phrase_hits(text, (gid.replace("_", " "),))
        if hits > top:
            best, top = gid, hits
    if best:
        return best, []
    toks = set(words(text))
    near = [gid for gid, g in GARMENTS.items() if toks & set(words(" ".join(g["aliases"]) + " " + g["name"]))]
    return None, near[:8] or list(GARMENTS)[:12]


def _parse(text: str) -> dict:
    found: dict = {}
    toks = words(text)
    for t in toks:
        up = t.upper()
        if up in LETTERS and "size" in toks:
            found["size"] = up
    m = re.search(r"\bsize\s+(xxs|xs|s|m|l|xl|xxl|3xl|4xl|5xl)\b", text, re.I)
    if m:
        found["size"] = m.group(1).upper()
    for word, who in (("women", "women"), ("woman", "women"), ("ladies", "women"), ("girl", "kids"), ("boy", "kids"), ("child", "kids"), ("kid", "kids"), ("baby", "kids"), ("men", "men"), ("man", "men"), ("mens", "men")):
        if word in toks:
            found.setdefault("who", who)
    m = re.search(r"(\d{2,3})\s*(cm)?\s*(wide|width)", text, re.I)
    if m:
        found["fabric_width"] = float(m.group(1))
    for fit in FITS:
        if fit in toks:
            found["fit"] = fit
    for fid, f in FABRICS.items():
        if phrase_hits(text, (f["name"].lower(), fid.replace("_", " "))):
            found["fabric"] = fid
            break
    return found


def pattern_for(garment="", who=None, size=None, height=None, chest=None, waist=None, hip=None, length=None, fit=None, unit="cm", seam_allowance=1.5, fabric_width=None, fabric=None) -> dict:
    text = str(garment or "")
    if len(text) > 300:
        raise AssistError("describe the garment in 300 characters or fewer")
    unit = unit_of(unit)
    gid, near = find_garment(text)
    if gid is None:
        return {"tool": "pattern", "query": text, "garment": None, "suggestions": near, "note": "No garment matched; pick one of the suggestions, or list them all with the list tool."}
    parsed = _parse(text) if gid != text.strip().lower() else {}
    g = GARMENTS[gid]
    who = who or parsed.get("who") or ("kids" if g["who"] == "kids" else "men" if g["who"] == "men" else "women")
    if g["who"] == "kids":
        who = "kids"
    fit = fit or parsed.get("fit") or "regular"
    b = body(who, size or parsed.get("size"), height, chest, waist, hip, fit, unit)
    sa = number(seam_allowance, "seam allowance", 0, 5, unit)
    if fabric_width is None or fabric_width == "":
        width = parsed.get("fabric_width") or 150.0
        if not 60 <= width <= 320:
            raise AssistError("fabric width must be within 60 to 320 cm")
    else:
        width = number(fabric_width, "fabric width", 60, 320, unit)
    own = number(length, "length", 10, 300, unit)
    b.len = own if own is not None else g["length"](b)
    b.sl = SLEEVES[g["sleeve"]](b) if g["sleeve"] else b.arm
    pieces = []
    for p in g["pieces"]:
        w, h = float(p["w"](b)), float(p["h"](b))
        pieces.append({"name": p["name"], "count": p["count"], "fold": p["fold"], "grain": p["grain"], "width": round(w, 1), "height": round(h, 1), "cut_width": round(w + 2 * sa, 1), "cut_height": round(h + 2 * sa, 1)})
    fabric_id = choice(fabric or parsed.get("fabric"), "fabric", tuple(FABRICS), None) if (fabric or parsed.get("fabric")) else USES[g["use"]]["fabrics"][0]
    knit = any(k in fabric_id for k in KNIT_WORDS) or FABRICS[fabric_id]["stretch"] in ("medium", "high")
    second = [p for p in pieces if is_lining(p["name"])]
    lay = layout([p for p in pieces if not is_lining(p["name"])], width)
    lining = layout(second, width) if second else None
    result = {
        "tool": "pattern",
        "query": text,
        "garment": gid,
        "name": g["name"],
        "category": CATEGORY_NAMES[g["cat"]],
        "difficulty": LEVELS[g["level"]],
        "level": g["level"],
        "hours": g["hours"],
        "who": who,
        "size": (size or parsed.get("size") or ("by height" if who == "kids" else "M")).upper() if who != "kids" else "by height",
        "fit": fit,
        "unit": unit,
        "body": {k: _show(getattr(b, k), unit) for k in ("hgt", "chest", "waist", "hip")},
        "garment_length": _show(b.len, unit),
        "seam_allowance": _show(sa, unit),
        "pieces": [_shown_piece(p, unit) for p in pieces],
        "fabric": fabric_card(fabric_id),
        "fabric_choices": [FABRICS[f]["name"] for f in USES[g["use"]]["fabrics"]],
        "notions": g["notions"] + (["Fusible interfacing"] if any(w in " ".join(p["name"].lower() for p in pieces) for w in ("collar", "cuff", "waistband", "facing", "placket")) and not any("interfacing" in n.lower() for n in g["notions"]) else []),
        "stitches": stitches(pieces, g, knit),
        "steps": steps(pieces, g, knit, fabric_id),
        "yardage": _shown_layout(lay, unit, lining),
        "notes": _notes(g, lay, pieces),
        "draft": draft_rects(pieces, sa),
    }
    return result


def _show(cm: float, unit: str) -> float:
    return round(cm / INCH, 2) if unit == "in" else round(cm, 1)


def _shown_piece(p: dict, unit: str) -> dict:
    out = dict(p)
    for k in ("width", "height", "cut_width", "cut_height"):
        out[k] = _show(p[k], unit)
    return out


def _names(pieces) -> str:
    return " ".join(p["name"].lower() for p in pieces)


def stitches(pieces, g, knit: bool) -> list[str]:
    names = _names(pieces)
    out = ["Straight stitch for seams" if not knit else "Stretch or narrow zigzag stitch for seams"]
    out.append("Overlock or zigzag to finish raw edges" if not knit else "Overlock (serger) or a twin needle on hems")
    if "collar" in names or "cuff" in names or "button" in " ".join(g["notions"]).lower():
        out.append("Buttonholes")
    if any(w in names for w in ("pocket", "yoke", "placket", "fly")) or g["id"] in ("jeans", "cargo_pants", "denim_jacket"):
        out.append("Topstitching")
    if any(w in names for w in ("skirt", "peplum", "kali", "puff", "frock")) or g["id"] in ("salwar", "maxi_dress"):
        out.append("Gathering stitch (long straight stitch)")
    if any(p["grain"] == "bias" for p in pieces) or g["id"] in ("dupatta", "slip_dress", "camisole"):
        out.append("Rolled or narrow hem")
    if g["level"] >= 4 and g["cat"] in ("outer", "ethnic"):
        out.append("Hand slip stitch for linings and hems")
    return out


def steps(pieces, g, knit: bool, fabric_id: str) -> list[str]:
    names = _names(pieces)

    def has(*w: str) -> bool:
        return any(x in names for x in w)

    notions = " ".join(g["notions"]).lower()
    care = FABRICS[fabric_id]["care"]
    out = ["Pre-wash the fabric the way the finished garment will be washed, then press it." if care != "dry" else "Steam the fabric to pre-shrink it (it is dry clean only), then press it."]
    out.append("Cut every piece on the grain shown, mark notches and fold lines: " + ", ".join(f"{p['name']} x{p['count']}" for p in pieces) + ".")
    if "interfacing" in notions or has("collar", "cuff", "waistband", "facing", "placket"):
        out.append("Fuse interfacing to the " + ", ".join(w for w in ("collar", "cuffs", "facings", "placket", "waistband") if w.rstrip("s") in names) + " pieces.")
    if g["cat"] == "accessory" and g["id"] == "tote_bag":
        return out + ["Sew the handles into tubes, turn and topstitch them.", "Sew the inner pocket to one lining piece.", "Sew the bag body and the lining at the sides and bottom, then box the corners.", "Baste the handles to the bag top, drop the bag into the lining right sides together and sew around the top, leaving a gap.", "Turn through the gap, close it, and topstitch the top edge.", "Press the finished bag."]
    if g["id"] == "dupatta":
        return out + ["Square the ends on the straight grain.", "Roll-hem all four edges, or finish the ends with lace or tassels.", "Press, using a cloth for delicate fabric."]
    if g["cat"] in ("top", "outer", "dress", "kids") or has("bodice"):
        if not knit and g["level"] >= 2 and g["cat"] != "outer":
            out.append("Sew and press any bust or waist darts.")
        if has("pocket", "welt") and g["cat"] != "bottom":
            out.append("Make and attach the pockets while the pieces are flat.")
        if has("yoke"):
            out.append("Sew the back to the yoke, sandwiching it between the two yoke pieces.")
        if has("placket"):
            out.append("Make the front placket opening.")
        out.append("Join the fronts and back at the shoulder seams; finish and press them.")
        if has("hood"):
            out.append("Sew the hood pieces together and attach the hood to the neckline.")
        elif has("collar stand"):
            out.append("Make the collar, sew it into the stand, and attach the stand to the neckline.")
        elif has("collar"):
            out.append("Make the collar and attach it to the neckline.")
        elif has("neckband"):
            out.append("Join the neckband into a loop and sew it to the neckline, stretching it slightly.")
        elif has("facing"):
            out.append("Finish the neckline with the facing; understitch and press it inside.")
        elif has("binding"):
            out.append("Bind the neckline (and the armholes) with the binding strips.")
        if has("sleeve"):
            out.append("Set in the sleeves" + (" flat before the side seams." if knit or g["cat"] == "top" else ", easing the sleeve head into the armhole."))
        out.append("Sew the side seams" + (" and underarm sleeve seams in one pass." if has("sleeve") else "."))
        if has("skirt", "peplum", "kali") and g["cat"] != "bottom":
            out.append("Gather or join the skirt panels and sew them to the bodice at the waist.")
        if has("leg"):
            out.append("Sew the inside leg seams, then the crotch seam, and join the legs to the bodice.")
    if g["cat"] in ("bottom", "ethnic", "sleep") and has("leg", "kali", "front", "skirt"):
        if has("pocket"):
            out.append("Make the pockets and attach them to the fronts (and backs) while flat.")
        if has("yoke"):
            out.append("Sew the back yokes to the back legs.")
        if has("fly"):
            out.append("Sew the fly front and insert the zip.")
        if has("leg"):
            out.append("Sew the outside leg seams, then the inside leg seams, then the crotch seam from front to back.")
        else:
            out.append("Join the panels at the side seams, leaving the zip opening.")
        if "zip" in notions and not has("fly"):
            out.append("Insert the zip.")
        if has("waistband") and "elastic" not in notions:
            out.append("Attach the waistband, fold it in and slip stitch or stitch in the ditch to close.")
        elif "elastic" in notions or "drawstring" in notions or has("casing"):
            out.append("Make the waist casing and thread the elastic or drawstring through it.")
        if has("ankle band", "cuff"):
            out.append("Attach the ankle bands or cuffs.")
    if g["cat"] in ("top", "outer", "dress") and "zip" in notions and not has("leg", "fly"):
        out.append("Insert the zip.")
    if has("cuff") and g["cat"] != "bottom":
        out.append("Attach the cuffs" + (" and the hem band." if has("hem band") else "."))
    elif has("hem band"):
        out.append("Attach the hem band, stretching it to fit.")
    if has("lining"):
        out.append("Assemble the lining the same way and join it to the garment at the openings; understitch and turn.")
    if "button" in notions:
        out.append("Mark and sew the buttonholes, then sew on the buttons.")
    if "hook" in notions or "snap" in notions:
        out.append("Sew on the hooks, eyes or snaps.")
    if "seam sealing" in notions:
        out.append("Seal every seam from the inside with seam tape.")
    hem = "twin needle or coverstitch" if knit else "narrow rolled hem" if FABRICS[fabric_id]["drape"] == "fluid" and FABRICS[fabric_id]["gsm"][1] < 110 else "double-fold hem" if g["level"] < 4 else "blind hem by hand"
    out.append(f"Hem the garment with a {hem}.")
    out.append("Give the finished garment a final press.")
    return out


def layout(pieces, fabric_width: float) -> dict:
    boxes = []
    for p in pieces:
        w, h = p["cut_width"] * (2 if p["fold"] else 1), p["cut_height"]
        if p["grain"] == "bias" and p["cut_width"] <= 8:
            w, h = min(fabric_width, (p["cut_width"] + p["cut_height"]) / 1.414), p["cut_width"] * 1.414
        elif p["grain"] == "bias":
            side = (p["cut_width"] + p["cut_height"]) / 1.414
            w, h = side * (2 if p["fold"] else 1), side
        for _ in range(p["count"]):
            boxes.append((w, h, p["name"]))
    too_wide = []
    placed = []
    for i, (w, h, name) in enumerate(boxes):
        if w > fabric_width:
            if h <= fabric_width:
                w, h = h, w
            else:
                too_wide.append(name)
                w = fabric_width
        placed.append((w, h, name))
    placed.sort(key=lambda x: (-x[1], -x[0]))
    sky = [[0.0, fabric_width, 0.0]]
    starts: set[float] = set()
    total = 0.0
    for w, h, _ in placed:
        best = None
        for i, (x, _, _) in enumerate(sky):
            if x + w > fabric_width + 1e-6:
                break
            reach, top, j = x, 0.0, i
            while reach < x + w - 1e-6:
                top = max(top, sky[j][2])
                reach += sky[j][1]
                j += 1
            if best is None or top < best[1] - 1e-6:
                best = (x, top)
        x, y = best
        starts.add(round(y, 1))
        total = max(total, y + h)
        right = x + w
        kept = []
        for sx, sw, sy in sky:
            if sx + sw <= x or sx >= right:
                kept.append([sx, sw, sy])
                continue
            if sx < x:
                kept.append([sx, x - sx, sy])
            if sx + sw > right:
                kept.append([right, sx + sw - right, sy])
        kept.append([x, w, y + h])
        kept.sort(key=lambda s: s[0])
        sky = []
        for seg in kept:
            if sky and abs(sky[-1][2] - seg[2]) < 1e-6:
                sky[-1][1] += seg[1]
            else:
                sky.append(seg)
    with_spare = total * 1.10 + 10
    return {"fabric_width": fabric_width, "rows": len(starts), "length": total, "buy": with_spare, "too_wide": sorted(set(too_wide))}


def is_lining(name: str) -> bool:
    n = name.lower()
    return "lining" in n or "pocket bag" in n or "(lining fabric)" in n


def _shown_layout(lay: dict, unit: str, lining: dict | None = None) -> dict:
    buy_m = lay["buy"] / 100
    extra = {}
    if lining:
        lm = lining["buy"] / 100
        extra = {"lining": f"{lm:.2f} m ({lm / 0.9144:.2f} yd)", "lining_metres": round(lm, 2)}
    return {
        **extra,
        "fabric_width": shown_length(lay["fabric_width"], unit, 0),
        "layout_length": shown_length(lay["length"], unit, 0),
        "buy": f"{buy_m:.2f} m ({buy_m / 0.9144:.2f} yd)",
        "buy_metres": round(buy_m, 2),
        "buy_yards": round(buy_m / 0.9144, 2),
        "rows": lay["rows"],
        "too_wide": lay["too_wide"],
    }


def _notes(g, lay, pieces) -> list[str]:
    out = ["Pieces are cutting rectangles (the bounding box of each piece plus seam allowance), for planning, cutting layout and buying fabric; shape each piece within its rectangle from a drafted or bought pattern."]
    if lay["too_wide"]:
        out.append("Wider than the fabric: " + ", ".join(lay["too_wide"]) + "; add a seam or buy a wider fabric.")
    if any(p["grain"] == "bias" for p in pieces):
        out.append("Bias-cut pieces take much more fabric; the estimate allows for it.")
    out.append("The fabric to buy includes 10 percent and 10 cm spare for shrinkage, straightening and matching; add more for large prints, plaids or a one-way nap. Rectangles do not nest the way shaped pieces do, so the estimate is on the generous side.")
    if any(is_lining(p["name"]) for p in pieces):
        out.append("Lining and pocket bags are counted separately, as lining fabric of the same width.")
    return out


def draft_rects(pieces, sa: float) -> list[dict]:
    out, x, y, row_h, gap = [], 0.0, 0.0, 0.0, 30.0
    limit = 1800.0
    for p in pieces:
        w, h = p["cut_width"] * 10, p["cut_height"] * 10
        if p["fold"]:
            w *= 2
        if x > 0 and x + w > limit:
            x, y, row_h = 0.0, y + row_h + gap, 0.0
        name = p["name"] if p["count"] == 1 else f"{p['name']} (cut {p['count']})"
        out.append({"name": name[:64], "x": round(x, 1), "y": round(-y - h, 1), "width": round(max(w, 1.0), 1), "height": round(max(h, 1.0), 1)})
        x += w + gap
        row_h = max(row_h, h)
    return out


def yardage(garment="", fabric_width=None, who=None, size=None, height=None, fit=None, unit="cm", seam_allowance=1.5) -> dict:
    found = pattern_for(garment, who=who, size=size, height=height, fit=fit, unit=unit, seam_allowance=seam_allowance, fabric_width=fabric_width)
    if not found.get("garment"):
        found["tool"] = "yardage"
        return found
    return {"tool": "yardage", "garment": found["garment"], "name": found["name"], "size": found["size"], "who": found["who"], "unit": found["unit"], "yardage": found["yardage"], "pieces": len(found["pieces"]), "notes": found["notes"][1:]}


def list_garments() -> list[dict]:
    return [{"id": g["id"], "name": g["name"], "category": CATEGORY_NAMES[g["cat"]], "difficulty": LEVELS[g["level"]]} for g in GARMENTS.values()]
