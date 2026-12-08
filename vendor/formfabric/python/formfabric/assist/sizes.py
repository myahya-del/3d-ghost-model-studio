from __future__ import annotations

from .common import INCH, AssistError, choice, number, shown_length, unit_of

LETTERS = ("XXS", "XS", "S", "M", "L", "XL", "XXL", "3XL", "4XL", "5XL")

CATEGORIES = {
    "women_tops": "Women's tops, blouses, kurtas and jackets",
    "women_bottoms": "Women's skirts, trousers and jeans",
    "women_dresses": "Women's dresses and jumpsuits",
    "men_tops": "Men's shirts, T-shirts, kurtas and jackets",
    "men_bottoms": "Men's trousers, jeans and shorts",
    "kids": "Children's clothing, sized by height",
}

SYSTEMS = {
    "INT": "International letters",
    "IN": "India",
    "US": "United States",
    "UK": "United Kingdom",
    "EU": "Europe (Germany, Netherlands, Nordics)",
    "FR": "France, Spain, Portugal",
    "IT": "Italy",
    "JP": "Japan",
    "CN": "China",
    "KR": "South Korea",
    "AU": "Australia and New Zealand",
    "BR": "Brazil",
    "MX": "Mexico",
}

WOMEN_BANDS = {
    "bust": (76, 80, 84, 88, 94, 100, 106, 112, 118, 124, 130),
    "waist": (58, 62, 66, 70, 76, 82, 88, 94, 100, 106, 112),
    "hip": (84, 88, 92, 96, 102, 108, 114, 120, 126, 132, 138),
}
MEN_BANDS = {
    "chest": (78, 82, 88, 94, 100, 106, 112, 118, 124, 130, 136),
    "waist": (66, 70, 76, 82, 88, 94, 100, 106, 112, 118, 124),
    "hip": (80, 84, 90, 96, 102, 108, 114, 120, 126, 132, 138),
}
KID_HEIGHTS = (92, 98, 104, 110, 116, 122, 128, 134, 140, 146, 152, 158, 164)
KID_AGES = ("2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14")
KID_CHEST = (52, 54, 56, 58, 60, 62, 64, 67, 70, 73, 76, 80, 84)

WOMEN = {
    "INT": LETTERS,
    "IN": ("30", "32", "34", "36", "38", "40", "42", "44", "46", "48"),
    "US": ("00", "0-2", "4-6", "8-10", "12-14", "16-18", "20", "22", "24", "26"),
    "UK": ("2-4", "4-6", "8-10", "12-14", "16-18", "20-22", "24", "26", "28", "30"),
    "EU": ("30", "30-32", "34-36", "38-40", "42-44", "46-48", "50", "52", "54", "56"),
    "FR": ("32", "32-34", "36-38", "40-42", "44-46", "48-50", "52", "54", "56", "58"),
    "IT": ("34", "34-36", "38-40", "42-44", "46-48", "50-52", "54", "56", "58", "60"),
    "JP": ("3", "5", "7-9", "11-13", "15-17", "19-21", "23", "25", "27", "29"),
    "CN": ("150/76A", "155/80A", "160/84A", "165/88A", "170/92A", "175/100A", "175/104A", "180/112A", "180/116A", "185/124A"),
    "KR": ("33", "44", "55", "66", "77", "88", "99", "110", "120", "130"),
    "AU": ("2-4", "4-6", "8-10", "12-14", "16-18", "20-22", "24", "26", "28", "30"),
    "BR": ("32 (PP)", "34 (PP)", "36-38 (P)", "40-42 (M)", "44-46 (G)", "48-50 (GG)", "52 (XG)", "54 (XXG)", "56 (EXG)", "58 (EXG)"),
    "MX": ("XCH", "CH", "CH", "M", "G", "EG", "2EG", "3EG", "4EG", "5EG"),
}
MEN_TOPS = {
    "INT": LETTERS,
    "IN": ("36", "37", "38", "40", "42", "44", "46", "48", "50", "52"),
    "US": ("32", "34", "36", "38-40", "40-42", "44", "46", "48", "50", "52"),
    "UK": ("32", "34", "36", "38-40", "40-42", "44", "46", "48", "50", "52"),
    "EU": ("40", "42-44", "44-46", "48-50", "50-52", "54", "56", "58", "60", "62"),
    "FR": ("40", "42-44", "44-46", "48-50", "50-52", "54", "56", "58", "60", "62"),
    "IT": ("42", "44", "46", "48-50", "52", "54", "56", "58", "60", "62"),
    "JP": ("XS", "S", "M", "L", "LL", "3L", "4L", "5L", "6L", "7L"),
    "CN": ("160/80A", "165/84A", "170/88A", "175/96A", "180/100A", "185/108A", "185/112A", "190/120A", "190/124A", "195/132A"),
    "KR": ("85", "90", "95", "100", "105", "110", "115", "120", "125", "130"),
    "AU": ("32", "34", "36", "38-40", "40-42", "44", "46", "48", "50", "52"),
    "BR": ("PP", "PP", "P", "M", "G", "GG", "XG", "XGG", "EG", "EGG"),
    "MX": ("32", "34", "36", "38-40", "40-42", "44", "46", "48", "50", "52"),
}
MEN_BOTTOMS = {
    "INT": LETTERS,
    "IN": ("26", "28", "30", "32", "34", "36", "40", "42", "44", "46"),
    "US": ("26", "28", "30", "32", "34", "36", "40", "42", "44", "46"),
    "UK": ("26", "28", "30", "32", "34", "36", "40", "42", "44", "46"),
    "EU": ("40", "42", "44-46", "48", "50-52", "54", "56", "58", "60", "62"),
    "FR": ("34", "36", "38-40", "42", "44", "46", "48-50", "52", "54", "56"),
    "IT": ("40", "42", "44-46", "48", "50-52", "54", "56", "58", "60", "62"),
    "JP": ("W66", "W70", "W76", "W82", "W88", "W94", "W100", "W106", "W112", "W118"),
    "CN": ("160/66A", "165/70A", "170/76A", "175/82A", "180/88A", "185/94A", "185/100A", "190/106A", "190/112A", "195/118A"),
    "KR": ("26", "28", "30", "32", "34", "36", "40", "42", "44", "46"),
    "AU": ("26", "28", "30", "32", "34", "36", "40", "42", "44", "46"),
    "BR": ("36", "38", "40", "42", "44", "46", "48", "50", "52", "54"),
    "MX": ("26", "28", "30", "32", "34", "36", "40", "42", "44", "46"),
}
KIDS = {
    "INT": tuple(f"{a}Y" for a in KID_AGES),
    "IN": tuple(f"{a}-{int(a) + 1}Y" for a in KID_AGES),
    "US": ("2T", "3T", "4", "5", "6", "7", "8", "10", "10-12", "12", "14", "14-16", "16"),
    "UK": tuple(f"{a}-{int(a) + 1} years" for a in KID_AGES),
    "EU": tuple(str(h) for h in KID_HEIGHTS),
    "FR": tuple(f"{a} ans" for a in KID_AGES),
    "IT": tuple(f"{a} anni" for a in KID_AGES),
    "JP": ("90", "100", "100", "110", "120", "120", "130", "130", "140", "150", "150", "160", "160"),
    "CN": tuple(f"{h}/{c}" for h, c in zip(KID_HEIGHTS, KID_CHEST)),
    "KR": ("90", "100", "100", "110", "120", "120", "130", "130", "140", "150", "150", "160", "160"),
    "AU": KID_AGES,
    "BR": ("2", "3", "4", "6", "6", "8", "8", "10", "10", "12", "12", "14", "16"),
    "MX": ("2", "3", "4", "5", "6", "7", "8", "10", "10", "12", "14", "14", "16"),
}
LABELS = {"women_tops": WOMEN, "women_bottoms": WOMEN, "women_dresses": WOMEN, "men_tops": MEN_TOPS, "men_bottoms": MEN_BOTTOMS, "kids": KIDS}

FITS = {"slim": "Slim, close to the body", "regular": "Regular, the chart's own ease", "relaxed": "Relaxed, roomier than the chart"}
BMI_STEPS = {"women": (17.5, 19.0, 21.5, 24.0, 27.0, 30.0, 33.0, 36.0, 39.0), "men": (17.0, 18.5, 21.0, 23.5, 26.0, 29.0, 32.0, 35.0, 38.0)}
PETITE = {"women": 160.0, "men": 170.0}
TALL = {"women": 175.0, "men": 188.0}


def chart_names() -> list[str]:
    return [f"{c}:{s}" for c in CATEGORIES for s in SYSTEMS]


def _band(edges: tuple, value: float) -> tuple[int, float]:
    n = len(edges) - 1
    if value < edges[0]:
        return -1, 0.0
    for i in range(n):
        if value < edges[i + 1]:
            return i, (value - edges[i]) / (edges[i + 1] - edges[i])
    return n, 1.0


def _who(category: str) -> str:
    return "kids" if category == "kids" else category.split("_")[0]


def _labels(category: str, index: int) -> dict:
    return {sys: LABELS[category][sys][index] for sys in SYSTEMS}


def predict_size(category="women_tops", height=None, weight=None, chest=None, waist=None, hip=None, inseam=None, fit="regular", unit="cm", system=None) -> dict:
    category = choice(category, "category", tuple(CATEGORIES), "women_tops")
    fit = choice(fit, "fit", tuple(FITS), "regular")
    unit = unit_of(unit)
    system = choice(system, "system", tuple(SYSTEMS), None)
    m = {
        "height": number(height, "height", 50, 230, unit),
        "weight": number(weight, "weight", 8, 300, "kg"),
        "chest": number(chest, "chest", 40, 200, unit),
        "waist": number(waist, "waist", 35, 200, unit),
        "hip": number(hip, "hip", 45, 210, unit),
        "inseam": number(inseam, "inseam", 30, 110, unit),
    }
    notes: list[str] = []
    if category == "kids":
        return _kids(m, fit, unit, system, notes)
    who = _who(category)
    bands = WOMEN_BANDS if who == "women" else MEN_BANDS
    upper = "bust" if who == "women" else "chest"
    reads: list[tuple[str, int, float]] = []
    wanted = {"tops": [upper], "bottoms": ["waist", "hip"], "dresses": [upper, "waist", "hip"]}[category.split("_")[1]]
    for key in wanted:
        value = m["chest"] if key in ("bust", "chest") else m[key]
        if value is not None:
            i, frac = _band(bands[key], value)
            reads.append((key, i, frac))
    if category.endswith("tops") and not reads and m["waist"] is not None:
        i, frac = _band(bands["waist"], m["waist"])
        reads.append(("waist", i, frac))
        notes.append(f"No {upper} measurement was given, so the waist decided; measure the fullest part of the {upper} for a better answer.")
    basis = "measured"
    if not reads:
        if m["height"] is None or m["weight"] is None:
            need = {"tops": upper, "bottoms": "waist and hip", "dresses": f"{upper}, waist and hip"}[category.split("_")[1]]
            raise AssistError(f"give the {need}, or both height and weight for an estimate")
        bmi = m["weight"] / ((m["height"] / 100) ** 2)
        i = sum(1 for step in BMI_STEPS[who] if bmi >= step)
        reads.append(("height and weight", i, 0.5))
        basis = "estimated"
        notes.append(f"Estimated from height and weight (body mass index {bmi:.1f}); a tape measure gives a far better answer than this estimate.")
    key, index, frac = max(reads, key=lambda r: (r[1], r[2]))
    if index < 0:
        index, frac = 0, 0.0
        notes.append(f"The {key} is below the smallest size on the chart; look for petite or junior ranges, or take in the smallest size.")
    if index >= len(LETTERS):
        index, frac = len(LETTERS) - 1, 1.0
        notes.append(f"The {key} is above the largest size on the chart; made-to-measure or an extended range will fit better.")
    between = None
    if basis == "measured" and frac >= 0.75 and index + 1 < len(LETTERS):
        between = LETTERS[index + 1]
        if fit == "relaxed":
            index += 1
            notes.append(f"Between {LETTERS[index - 1]} and {LETTERS[index]}: the larger size was chosen for a relaxed fit.")
        else:
            notes.append(f"Between {LETTERS[index]} and {between}: size up to {between} for a looser fit.")
    elif basis == "measured" and frac <= 0.2 and index > 0 and fit == "slim":
        notes.append(f"At the bottom of {LETTERS[index]}: {LETTERS[index - 1]} may suit a slim fit in stretch fabrics.")
    elif fit == "relaxed" and basis == "estimated" and index + 1 < len(LETTERS):
        index += 1
    if len({r[1] for r in reads}) > 1:
        split = ", ".join(f"{r[0]} {LETTERS[max(0, min(r[1], len(LETTERS) - 1))]}" for r in reads)
        notes.append(f"The measurements point to different sizes ({split}); the largest was taken so nothing is tight, and the rest can be taken in.")
    length = _length(who, m["height"])
    if length:
        notes.append(length)
    if m["inseam"] is not None and category.endswith(("bottoms", "dresses")):
        leg = m["inseam"] / INCH
        word = "short (30 in)" if leg < 30.5 else "regular (32 in)" if leg < 33 else "long (34 in)" if leg < 35 else "extra long (36 in)"
        notes.append(f"Inseam {leg:.1f} in: choose the {word} leg length.")
    result = {
        "tool": "size",
        "category": category,
        "category_name": CATEGORIES[category],
        "size": LETTERS[index],
        "labels": _labels(category, index),
        "basis": basis,
        "decided_by": key,
        "between": between,
        "fit": fit,
        "unit": unit,
        "measurements": {k: (round(v / INCH, 1) if unit == "in" and k != "weight" else round(v, 1)) for k, v in m.items() if v is not None},
        "body": _body(category, index, unit),
        "notes": notes + ["Charts differ between brands; check the brand's own chart where one is given."],
    }
    if system:
        result["system"] = system
        result["label"] = result["labels"][system]
    return result


def _length(who: str, height) -> str | None:
    if height is None:
        return None
    if height < PETITE[who]:
        return f"Height {height:.0f} cm: petite or short lengths will suit you."
    if height >= TALL[who]:
        return f"Height {height:.0f} cm: tall or long lengths will suit you."
    return None


def _body(category: str, index: int, unit: str) -> dict:
    if category == "kids":
        lo, hi = KID_HEIGHTS[index] - 3, KID_HEIGHTS[index] + 3
        return {"height": f"{shown_length(lo, unit, 0)} to {shown_length(hi, unit, 0)}", "chest": shown_length(KID_CHEST[index], unit, 0)}
    bands = WOMEN_BANDS if _who(category) == "women" else MEN_BANDS
    return {k: f"{shown_length(v[index], unit, 0)} to {shown_length(v[index + 1], unit, 0)}" for k, v in bands.items()}


def _kids(m: dict, fit: str, unit: str, system, notes: list) -> dict:
    if m["height"] is None:
        if m["chest"] is None:
            raise AssistError("children are sized by height; give the height (and the chest if you have it)")
        index = min(range(len(KID_CHEST)), key=lambda i: abs(KID_CHEST[i] - m["chest"]))
        decided = "chest"
    else:
        index = min(range(len(KID_HEIGHTS)), key=lambda i: abs(KID_HEIGHTS[i] - m["height"]))
        decided = "height"
        if m["height"] > KID_HEIGHTS[index] + 1 and index + 1 < len(KID_HEIGHTS):
            index += 1
            notes.append("Between two heights: the taller size was chosen so the child has room to grow.")
        if m["chest"] is not None and m["chest"] > KID_CHEST[index] + 2 and index + 1 < len(KID_HEIGHTS):
            index += 1
            notes.append("The chest is fuller than this height's chart, so one size up was chosen.")
        if m["height"] < KID_HEIGHTS[0] - 3:
            notes.append("Below the smallest height here; use baby sizes.")
        if m["height"] > KID_HEIGHTS[-1] + 3:
            notes.append("Taller than the children's chart; try the smallest adult sizes.")
    if fit == "relaxed" and index + 1 < len(KID_HEIGHTS):
        index += 1
        notes.append("Relaxed fit: one size up for growing room.")
    result = {
        "tool": "size",
        "category": "kids",
        "category_name": CATEGORIES["kids"],
        "size": KIDS["INT"][index],
        "labels": _labels("kids", index),
        "basis": "measured",
        "decided_by": decided,
        "between": None,
        "fit": fit,
        "unit": unit,
        "measurements": {k: (round(v / INCH, 1) if unit == "in" and k != "weight" else round(v, 1)) for k, v in m.items() if v is not None},
        "body": _body("kids", index, unit),
        "notes": notes + ["Children grow fast; buy or cut with growing room in mind."],
    }
    if system:
        result["system"] = system
        result["label"] = result["labels"][system]
    return result


def size_chart(category="women_tops", system="INT", unit="cm") -> dict:
    category = choice(category, "category", tuple(CATEGORIES), "women_tops")
    system = choice(system, "system", tuple(SYSTEMS), "INT")
    unit = unit_of(unit)
    rows = []
    count = len(KID_HEIGHTS) if category == "kids" else len(LETTERS)
    for i in range(count):
        rows.append({"size": LABELS[category]["INT"][i], "label": LABELS[category][system][i], "body": _body(category, i, unit)})
    return {"tool": "chart", "category": category, "category_name": CATEGORIES[category], "system": system, "system_name": SYSTEMS[system], "unit": unit, "rows": rows}
