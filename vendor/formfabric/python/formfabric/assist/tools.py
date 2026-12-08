from __future__ import annotations

from .common import AssistError
from .fabrics import BUDGETS, CARES, DRAPES, FABRICS, STRETCH, fabric_card, list_uses, recommend_fabric
from .patterns import FITS, GARMENTS, WHO, list_garments, pattern_for, yardage
from .sizes import CATEGORIES, LETTERS, SYSTEMS, predict_size, size_chart

READ_ONLY = {"readOnlyHint": True, "destructiveHint": False, "idempotentHint": True, "openWorldHint": False}
UNIT = {"type": "string", "enum": ["cm", "in"], "default": "cm", "description": "Unit of every length given and shown."}


def _len(what: str) -> dict:
    return {"type": "number", "description": f"{what}, in the chosen unit.", "minimum": 0}


MEASURES = {
    "height": _len("Height"),
    "chest": _len("Chest or bust at its fullest"),
    "waist": _len("Natural waist"),
    "hip": _len("Hip at its fullest"),
}

TOOLS = [
    {
        "name": "assist_size",
        "title": "Size predictor",
        "description": "Predict a clothing size from body measurements (or, as a rough estimate, from height and weight), with the label in 13 size systems, the body ranges of that size, a between-sizes note and length advice. Six chart categories: women's tops, bottoms and dresses, men's tops and bottoms, and children by height. Answers only; changes nothing.",
        "inputSchema": {"type": "object", "additionalProperties": False, "properties": {
            "category": {"type": "string", "enum": list(CATEGORIES), "default": "women_tops", "description": "Which chart to size against."},
            **MEASURES,
            "weight": {"type": "number", "description": "Weight in kg, used only when no chest, waist or hip is given.", "minimum": 0},
            "inseam": _len("Inside leg"),
            "fit": {"type": "string", "enum": list(FITS), "default": "regular", "description": "Preferred fit; decides which way a between-sizes answer goes."},
            "system": {"type": "string", "enum": list(SYSTEMS), "description": "Also return the label in this one system."},
            "unit": UNIT,
        }},
    },
    {
        "name": "assist_size_chart",
        "title": "Size chart",
        "description": "Return a whole size chart: every size of one category in one of 13 size systems, with the body measurement range of each size.",
        "inputSchema": {"type": "object", "additionalProperties": False, "properties": {
            "category": {"type": "string", "enum": list(CATEGORIES), "default": "women_tops"},
            "system": {"type": "string", "enum": list(SYSTEMS), "default": "INT"},
            "unit": UNIT,
        }},
    },
    {
        "name": "assist_fabric",
        "title": "Fabric recommender",
        "description": "Recommend fabrics for a use described in plain words (a season, an occasion, an activity or a garment; 79 uses are known), ranked, with weight, stretch, drape, breathability, warmth, care, cost, sustainability, and the formfabric fabric preset to simulate it with. Optional filters for budget, care, stretch, drape and sustainability.",
        "inputSchema": {"type": "object", "additionalProperties": False, "properties": {
            "text": {"type": "string", "maxLength": 500, "description": "What the fabric is for, for example 'monsoon office kurta' or 'wedding guest'."},
            "budget": {"type": "string", "enum": list(BUDGETS), "description": "Most you want to spend."},
            "care": {"type": "string", "enum": list(CARES), "description": "Most care you accept: machine is easiest, dry is dry clean."},
            "stretch": {"type": "string", "enum": list(STRETCH), "description": "Least stretch you need."},
            "drape": {"type": "string", "enum": list(DRAPES), "description": "Drape you want."},
            "eco": {"type": "boolean", "default": False, "description": "Prefer lower-impact fibres."},
            "top": {"type": "integer", "minimum": 1, "maximum": 10, "default": 3, "description": "How many fabrics to return."},
        }},
    },
    {
        "name": "assist_pattern",
        "title": "Text to pattern",
        "description": "Turn a plain request such as 'make a saree blouse in size M' into a sewing plan for one of 52 garments: every piece as a cutting rectangle in the chosen unit, the fabric to buy for a given fabric width, notions, stitches, ordered steps, difficulty and time. It also returns draft rectangles in mm that pattern_rectangle can place in the open garment, one call per piece.",
        "inputSchema": {"type": "object", "additionalProperties": False, "properties": {
            "garment": {"type": "string", "maxLength": 300, "description": "What to make, in words or a garment id."},
            "who": {"type": "string", "enum": list(WHO), "description": "Whose measurements to start from."},
            "size": {"type": "string", "enum": list(LETTERS), "description": "Letter size used for any measurement not given. Default M."},
            **MEASURES,
            "length": _len("Finished garment length, overriding the default for the garment"),
            "fit": {"type": "string", "enum": list(FITS), "default": "regular"},
            "fabric": {"type": "string", "enum": sorted(FABRICS), "description": "Fabric to plan with; default is the first choice for the garment."},
            "fabric_width": {"type": "number", "description": "Width of the fabric roll, in the chosen unit. Default 150 cm.", "minimum": 0},
            "seam_allowance": {"type": "number", "default": 1.5, "description": "Seam allowance in the chosen unit.", "minimum": 0},
            "unit": UNIT,
        }, "required": ["garment"]},
    },
    {
        "name": "assist_yardage",
        "title": "Fabric to buy",
        "description": "Estimate how much fabric to buy for one of 52 garments at a given fabric width, size and fit, in metres and yards, with 10 percent and 10 cm spare.",
        "inputSchema": {"type": "object", "additionalProperties": False, "properties": {
            "garment": {"type": "string", "maxLength": 300},
            "fabric_width": {"type": "number", "minimum": 0, "description": "Width of the fabric roll, in the chosen unit. Default 150 cm."},
            "who": {"type": "string", "enum": list(WHO)},
            "size": {"type": "string", "enum": list(LETTERS)},
            "height": _len("Height"),
            "fit": {"type": "string", "enum": list(FITS)},
            "seam_allowance": {"type": "number", "default": 1.5, "minimum": 0},
            "unit": UNIT,
        }, "required": ["garment"]},
    },
    {
        "name": "assist_catalogue",
        "title": "Assistant lists",
        "description": "List what the assistant knows: size categories and systems, fabric uses, fabrics, and garments. Use it to find an exact id before another assist tool.",
        "inputSchema": {"type": "object", "additionalProperties": False, "properties": {
            "list": {"type": "string", "enum": ["all", "sizes", "uses", "fabrics", "garments"], "default": "all"},
        }},
    },
]

NAMES = {t["name"] for t in TOOLS}


def catalogue(which: str = "all") -> dict:
    out: dict = {"tool": "catalogue"}
    if which in ("all", "sizes"):
        out["categories"] = [{"id": k, "name": v} for k, v in CATEGORIES.items()]
        out["systems"] = [{"id": k, "name": v} for k, v in SYSTEMS.items()]
        out["sizes"] = list(LETTERS)
    if which in ("all", "uses"):
        out["uses"] = list_uses()
    if which in ("all", "fabrics"):
        out["fabrics"] = [{"id": k, "name": f["name"]} for k, f in FABRICS.items()]
    if which in ("all", "garments"):
        out["garments"] = list_garments()
    if len(out) == 1:
        raise AssistError(f"list {which!r} is not known; choose all, sizes, uses, fabrics or garments")
    return out


def _args(name: str, args: dict) -> dict:
    allowed = set(next(t for t in TOOLS if t["name"] == name)["inputSchema"]["properties"])
    unknown = sorted(set(args) - allowed)
    if unknown:
        raise AssistError(f"{name} does not take {', '.join(unknown)}")
    return args


def call(name: str, args: dict | None = None) -> dict:
    if name not in NAMES:
        raise AssistError(f"no assistant tool named {name}")
    if args is not None and not isinstance(args, dict):
        raise AssistError("arguments must be an object")
    a = _args(name, dict(args or {}))
    if name == "assist_size":
        return predict_size(**a)
    if name == "assist_size_chart":
        return size_chart(**a)
    if name == "assist_fabric":
        return recommend_fabric(**a)
    if name == "assist_pattern":
        return pattern_for(**a)
    if name == "assist_yardage":
        return yardage(**a)
    return catalogue(a.get("list", "all"))


__all__ = ["NAMES", "READ_ONLY", "TOOLS", "call", "catalogue", "fabric_card"]
