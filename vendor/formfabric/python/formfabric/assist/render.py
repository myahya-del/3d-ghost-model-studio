from __future__ import annotations

TITLE = "formfabric assistant"


def _head(text: str) -> list[str]:
    return ["", text, "-" * len(text)]


def render(result: dict) -> str:
    tool = result.get("tool")
    lines = {"size": _size, "chart": _chart, "fabric": _fabric, "pattern": _pattern, "yardage": _yardage, "catalogue": _catalogue}.get(tool, _plain)(result)
    return "\n".join(lines).strip("\n") + "\n"


def _plain(r: dict) -> list[str]:
    return [f"{k}: {v}" for k, v in r.items()]


def _size(r: dict) -> list[str]:
    out = _head(f"{TITLE}: size for {r['category_name']}")
    out.append(f"Your size: {r['size']}" + (f" ({r['system']} {r['label']})" if r.get("system") else ""))
    out.append(f"Decided by: {r['decided_by']} ({r['basis']}), fit {r['fit']}")
    if r.get("between"):
        out.append(f"Between sizes: {r['size']} and {r['between']}")
    out.append("")
    out.append("The same size in each system:")
    for sys, label in r["labels"].items():
        out.append(f"  {sys:<4} {label}")
    out.append("")
    out.append("Body measurements for this size:")
    for k, v in r["body"].items():
        out.append(f"  {k:<7} {v}")
    if r["notes"]:
        out.append("")
        out.extend(f"- {n}" for n in r["notes"])
    return out


def _chart(r: dict) -> list[str]:
    out = _head(f"{TITLE}: {r['category_name']}, {r['system_name']} ({r['system']})")
    keys = list(r["rows"][0]["body"]) if r["rows"] else []
    out.append(f"  {'size':<6} {'label':<12} " + "  ".join(f"{k:<20}" for k in keys))
    for row in r["rows"]:
        out.append(f"  {row['size']:<6} {row['label']:<12} " + "  ".join(f"{row['body'][k]:<20}" for k in keys))
    return out


def _fabric(r: dict) -> list[str]:
    if not r.get("picks"):
        out = _head(f"{TITLE}: fabric")
        out.append(r.get("note", "Nothing matched."))
        if r.get("suggestions"):
            out.append("Try: " + ", ".join(r["suggestions"]))
        return out
    used = ", ".join(m["label"] for m in r["matched"]) or "your filters"
    out = _head(f"{TITLE}: fabric for {used}")
    for i, p in enumerate(r["picks"], 1):
        out.append(f"{i}. {p['name']} ({p['fibre']}, {p['weight']})")
        out.append(f"   {p['why']}")
        out.append(f"   stretch {p['stretch']}, drape {p['drape']}, breathability {p['breathability']}/5, warmth {p['warmth']}/5")
        out.append(f"   care: {p['care']}; cost: {p['cost']}; sustainability {p['sustainability']}/3; preset: {p['preset']}")
        if not p.get("fits_filters", True):
            out.append("   (does not meet every filter you set)")
    for m in r["matched"]:
        out.append(f"- {m['label']}: {m['note']}")
    if r.get("also_consider"):
        out.append("Also consider: " + ", ".join(r["also_consider"]))
    return out


def _pattern(r: dict) -> list[str]:
    if not r.get("garment"):
        out = _head(f"{TITLE}: pattern")
        out.append(r.get("note", "No garment matched."))
        out.append("Try: " + ", ".join(r.get("suggestions", [])))
        return out
    u = r["unit"]
    out = _head(f"{TITLE}: {r['name']} ({r['category']})")
    out.append(f"For: {r['who']}, size {r['size']}, {r['fit']} fit; length {r['garment_length']} {u}; seam allowance {r['seam_allowance']} {u}")
    out.append(f"Difficulty: {r['difficulty']}; about {r['hours']:g} hours")
    out.append(f"Fabric: {r['fabric']['name']} ({r['fabric']['weight']}); also good: {', '.join(r['fabric_choices'])}")
    out.append(f"Buy: {r['yardage']['buy']} of {r['yardage']['fabric_width']} wide fabric" + (f", and {r['yardage']['lining']} of lining" if r["yardage"].get("lining") else ""))
    out.append("")
    out.append(f"Pieces (cutting size incl. seam allowance, {u}):")
    for p in r["pieces"]:
        fold = ", on the fold" if p["fold"] else ""
        bias = ", on the bias" if p["grain"] == "bias" else ""
        out.append(f"  {p['name']:<22} x{p['count']}  {p['cut_width']:g} x {p['cut_height']:g}{fold}{bias}")
    out.append("")
    out.append("Notions: " + "; ".join(r["notions"]))
    out.append("Stitches: " + "; ".join(r["stitches"]))
    out.append("")
    out.append("Steps:")
    out.extend(f"  {i}. {s}" for i, s in enumerate(r["steps"], 1))
    out.append("")
    out.extend(f"- {n}" for n in r["notes"])
    return out


def _yardage(r: dict) -> list[str]:
    if not r.get("garment"):
        return _pattern(r)
    y = r["yardage"]
    out = _head(f"{TITLE}: fabric to buy for a {r['name']}")
    out.append(f"Buy {y['buy']} of {y['fabric_width']} wide fabric (size {r['size']}, {r['who']}).")
    if y.get("lining"):
        out.append(f"Lining and pocketing: {y['lining']} of the same width.")
    out.append(f"Layout: {r['pieces']} piece kinds in {y['rows']} rows, {y['layout_length']} long before spare.")
    if y["too_wide"]:
        out.append("Wider than the fabric: " + ", ".join(y["too_wide"]))
    out.extend(f"- {n}" for n in r["notes"])
    return out


def _catalogue(r: dict) -> list[str]:
    out = _head(f"{TITLE}: what it knows")
    if "categories" in r:
        out.append("Size categories: " + ", ".join(c["id"] for c in r["categories"]))
        out.append("Size systems: " + ", ".join(s["id"] for s in r["systems"]))
    if "uses" in r:
        out.append(f"Fabric uses ({len(r['uses'])}): " + ", ".join(u["id"] for u in r["uses"]))
    if "fabrics" in r:
        out.append(f"Fabrics ({len(r['fabrics'])}): " + ", ".join(f["id"] for f in r["fabrics"]))
    if "garments" in r:
        out.append(f"Garments ({len(r['garments'])}): " + ", ".join(g["id"] for g in r["garments"]))
    return out
