from __future__ import annotations

from math import pi


def P(name, count, fold, w, h, grain="length"):
    return {"name": name, "count": count, "fold": fold, "w": w, "h": h, "grain": grain}


def G(gid, name, who, cat, level, hours, use, length, pieces, notions, aliases=(), sleeve=None):
    return {"id": gid, "name": name, "who": who, "cat": cat, "level": level, "hours": hours, "use": use, "length": length, "sleeve": sleeve, "pieces": pieces, "notions": notions, "aliases": aliases}


SLEEVES = {"cap": lambda b: 10, "short": lambda b: 22, "elbow": lambda b: b.arm * 0.55, "three_quarter": lambda b: b.arm * 0.7, "long": lambda b: b.arm + 2}


def sleeve(b):
    return b.sl + b.U * 0.28


def front(n="Front", extra=2.0, h=None, fold=True, count=1):
    return P(n, count, fold, lambda b: b.C / 4 + extra, h or (lambda b: b.len + 2))


def back(n="Back", extra=2.0, h=None, fold=True, count=1):
    return P(n, count, fold, lambda b: b.C / 4 + extra, h or (lambda b: b.len))


def sleeves(n="Sleeve", count=2, extra=6.0):
    return P(n, count, False, lambda b: b.U + extra, sleeve)


def trouser_front(extra=3.0):
    return P("Front leg", 2, False, lambda b: b.H / 4 + b.H / 16 + extra, lambda b: b.len + 4)


def trouser_back(extra=3.0):
    return P("Back leg", 2, False, lambda b: b.H / 4 + b.H / 10 + extra, lambda b: b.len + 6)


def radius(b, length):
    return b.W / (2 * pi) + length


GARMENTS = [
    G("tshirt", "T-shirt", "unisex", "top", 2, 2.5, "tshirt", lambda b: b.hgt * 0.40,
      [front(extra=1, h=lambda b: b.len + 3), back(extra=1, h=lambda b: b.len + 1), sleeves(extra=4), P("Neckband", 1, False, lambda b: b.neck * 0.9, lambda b: 5)],
      ["Ballpoint or stretch needle", "Matching thread"], ("t shirt", "tee", "tshirt", "top"), "short"),
    G("tank_top", "Tank top", "unisex", "top", 1, 1.5, "tshirt", lambda b: b.hgt * 0.40,
      [front(extra=1, h=lambda b: b.len + 3), back(extra=1), P("Armhole binding", 2, False, lambda b: 4, lambda b: b.C * 0.47), P("Neck binding", 1, False, lambda b: 4, lambda b: b.neck * 1.6)],
      ["Ballpoint needle", "Matching thread"], ("tank", "vest top", "singlet", "sleeveless")),
    G("camisole", "Camisole", "women", "top", 2, 2.0, "blouse", lambda b: b.hgt * 0.33,
      [front(extra=2), back(extra=2), P("Neck facing", 2, True, lambda b: b.C / 4 + 2, lambda b: 8), P("Strap", 2, False, lambda b: 3, lambda b: 45)],
      ["Fine needle", "Adjustable strap sliders (optional)"], ("cami", "camisole", "slip top")),
    G("crop_top", "Crop top", "women", "top", 2, 2.0, "tshirt", lambda b: b.hgt * 0.22,
      [front(extra=1, h=lambda b: b.len + 3), back(extra=1, h=lambda b: b.len + 1), sleeves(extra=4), P("Neck binding", 1, False, lambda b: 4, lambda b: b.neck * 1.5)],
      ["Stretch needle (for knits)"], ("crop", "crop top", "cropped top"), "short"),
    G("shirt", "Button-up shirt", "unisex", "top", 4, 6.0, "shirt", lambda b: b.hgt * 0.44,
      [front(extra=4, h=lambda b: b.len + 4, fold=False, count=2), back(extra=3), P("Yoke", 2, True, lambda b: b.shoulder / 2 + 2, lambda b: 12), sleeves(extra=12), P("Cuff", 2, False, lambda b: 26, lambda b: 14), P("Collar", 2, True, lambda b: b.neck / 2 + 3, lambda b: 9), P("Collar stand", 2, True, lambda b: b.neck / 2 + 3, lambda b: 7), P("Sleeve placket", 2, False, lambda b: 5, lambda b: 18), P("Pocket", 1, False, lambda b: 13, lambda b: 15)],
      ["11 shirt buttons", "Light fusible interfacing", "Matching thread"], ("shirt", "button down", "button up", "formal shirt", "dress shirt"), "long"),
    G("blouse", "Blouse", "women", "top", 3, 4.0, "blouse", lambda b: b.hgt * 0.38,
      [front(extra=2), back(extra=2.5, fold=False, count=2), sleeves(extra=6), P("Front neck facing", 1, True, lambda b: 12, lambda b: 10), P("Back neck facing", 2, False, lambda b: 8, lambda b: 10)],
      ["6 small buttons", "Light fusible interfacing"], ("blouse", "womens top", "ladies top"), "three_quarter"),
    G("saree_blouse", "Saree blouse (choli)", "women", "top", 4, 5.0, "blouse", lambda b: b.hgt * 0.23,
      [front("Front", extra=3, h=lambda b: b.len + 6, fold=False, count=2), back(extra=2), sleeves(extra=4), front("Front lining", extra=3, h=lambda b: b.len + 6, fold=False, count=2), back("Back lining", extra=2), sleeves("Sleeve lining", extra=4)],
      ["6 to 8 hooks and eyes", "Cotton lining", "Optional cups"], ("saree blouse", "sari blouse", "choli", "blouse for saree"), "short"),
    G("polo", "Polo shirt", "unisex", "top", 3, 3.5, "racket_golf", lambda b: b.hgt * 0.42,
      [front(extra=1), back(extra=1), sleeves(extra=4), P("Rib collar", 1, True, lambda b: b.neck / 2 + 1, lambda b: 8), P("Placket", 2, False, lambda b: 4, lambda b: 16), P("Sleeve band", 2, False, lambda b: b.U * 0.9, lambda b: 6)],
      ["3 buttons", "Light knit interfacing"], ("polo", "polo shirt", "golf shirt"), "short"),
    G("peplum_top", "Peplum top", "women", "top", 3, 4.0, "blouse", lambda b: b.bl,
      [front("Bodice front", extra=2, h=lambda b: b.len + 3), back("Bodice back", extra=2.5, h=lambda b: b.len + 1, fold=False, count=2), P("Peplum", 2, True, lambda b: radius(b, 20), lambda b: radius(b, 20)), P("Neck facing", 2, True, lambda b: 12, lambda b: 10)],
      ["Invisible zip 40 cm", "Light interfacing"], ("peplum", "peplum top", "flared top")),
    G("tunic", "Tunic", "unisex", "top", 2, 3.0, "kurta", lambda b: b.hgt * 0.50,
      [front(extra=3, h=lambda b: b.len), back(extra=3), sleeves(extra=8), P("Neck facing", 2, True, lambda b: 13, lambda b: 10)],
      ["Light interfacing"], ("tunic", "long top", "smock"), "long"),
    G("kurta", "Kurta", "men", "top", 3, 5.0, "kurta", lambda b: b.hgt * 0.58,
      [front(extra=4, h=lambda b: b.len), back(extra=4), P("Sleeve", 2, False, lambda b: b.U + 8, lambda b: b.sl), P("Placket", 2, False, lambda b: 6, lambda b: 28), P("Mandarin collar", 2, True, lambda b: b.neck / 2 + 2, lambda b: 5), P("Side pocket bag", 2, False, lambda b: 18, lambda b: 22)],
      ["4 buttons or studs", "Light interfacing"], ("kurta", "mens kurta", "kurta pyjama"), "long"),
    G("kurti", "Kurti", "women", "top", 2, 4.0, "kurta", lambda b: b.hgt * 0.55,
      [front(extra=3, h=lambda b: b.len), back(extra=3), sleeves(extra=6), P("Neck facing", 2, True, lambda b: 13, lambda b: 11)],
      ["Light interfacing", "Optional piping"], ("kurti", "womens kurta", "ladies kurta"), "three_quarter"),
    G("hoodie", "Hoodie", "unisex", "outer", 3, 5.0, "hoodie", lambda b: b.hgt * 0.42,
      [front(extra=4, h=lambda b: b.len - 6), back(extra=4, h=lambda b: b.len - 6), sleeves(extra=10), P("Hood", 2, False, lambda b: b.hgt * 0.19, lambda b: b.hgt * 0.21), P("Kangaroo pocket", 1, True, lambda b: b.C / 8 + 6, lambda b: 22), P("Rib cuff", 2, False, lambda b: 20, lambda b: 16), P("Rib hem band", 1, True, lambda b: b.C * 0.85 / 2, lambda b: 16)],
      ["Drawcord 150 cm", "2 eyelets", "Stretch needle"], ("hoodie", "hooded sweatshirt", "hoody"), "long"),
    G("sweatshirt", "Sweatshirt", "unisex", "outer", 2, 3.5, "hoodie", lambda b: b.hgt * 0.40,
      [front(extra=4, h=lambda b: b.len - 6), back(extra=4, h=lambda b: b.len - 6), sleeves(extra=10), P("Rib neckband", 1, False, lambda b: b.neck * 0.95, lambda b: 6), P("Rib cuff", 2, False, lambda b: 20, lambda b: 16), P("Rib hem band", 1, True, lambda b: b.C * 0.85 / 2, lambda b: 16)],
      ["Stretch needle"], ("sweatshirt", "crewneck", "jumper", "pullover"), "long"),
    G("bomber_jacket", "Bomber jacket", "unisex", "outer", 4, 10.0, "puffer", lambda b: b.hgt * 0.38,
      [front(extra=4, h=lambda b: b.len - 6, fold=False, count=2), back(extra=4, h=lambda b: b.len - 6), sleeves(extra=10), P("Rib collar", 1, False, lambda b: b.neck + 4, lambda b: 10), P("Rib cuff", 2, False, lambda b: 20, lambda b: 14), P("Rib hem band", 1, False, lambda b: b.C * 0.85, lambda b: 14), front("Front lining", extra=4, h=lambda b: b.len - 6, fold=False, count=2), back("Back lining", extra=4, h=lambda b: b.len - 6), sleeves("Sleeve lining", extra=10), P("Welt pocket", 2, False, lambda b: 18, lambda b: 20)],
      ["Separating zip", "Lining fabric", "Fusible interfacing"], ("bomber", "bomber jacket", "flight jacket"), "long"),
    G("blazer", "Blazer", "unisex", "outer", 5, 20.0, "suit", lambda b: b.hgt * 0.44,
      [front(extra=8, h=lambda b: b.len + 4, fold=False, count=2), P("Side panel", 2, False, lambda b: b.C / 8 + 2, lambda b: b.len - 6), P("Back", 2, False, lambda b: b.C / 8 + 3, lambda b: b.len), P("Upper sleeve", 2, False, lambda b: b.U * 0.6 + 4, sleeve), P("Under sleeve", 2, False, lambda b: b.U * 0.45 + 4, lambda b: b.sl + 8), P("Under collar", 2, False, lambda b: b.neck / 2 + 6, lambda b: 9, "bias"), P("Top collar", 1, True, lambda b: b.neck / 2 + 6, lambda b: 9), P("Front facing", 2, False, lambda b: 12, lambda b: b.len + 4), P("Pocket flap", 2, False, lambda b: 17, lambda b: 7), P("Pocket bag", 4, False, lambda b: 18, lambda b: 20), front("Front lining", extra=2, h=lambda b: b.len, fold=False, count=2), P("Back lining", 2, False, lambda b: b.C / 8 + 4, lambda b: b.len), P("Sleeve lining", 4, False, lambda b: b.U * 0.6 + 4, sleeve)],
      ["Sew-in or fusible canvas", "Shoulder pads", "2 or 3 jacket buttons", "8 sleeve buttons", "Lining fabric"], ("blazer", "suit jacket", "sport coat"), "long"),
    G("waistcoat", "Waistcoat", "men", "outer", 3, 6.0, "suit", lambda b: b.hgt * 0.33,
      [front(extra=3, h=lambda b: b.len + 6, fold=False, count=2), P("Back (lining fabric)", 2, False, lambda b: b.C / 4 + 2, lambda b: b.len), front("Front lining", extra=3, h=lambda b: b.len + 6, fold=False, count=2), P("Welt pocket", 2, False, lambda b: 12, lambda b: 4), P("Back belt", 2, False, lambda b: 4, lambda b: 20)],
      ["5 buttons", "Fusible interfacing", "Buckle for back belt"], ("waistcoat", "vest", "gilet")),
    G("nehru_jacket", "Nehru jacket", "men", "outer", 4, 10.0, "groom", lambda b: b.hgt * 0.42,
      [front(extra=4, h=lambda b: b.len, fold=False, count=2), back(extra=3), P("Mandarin collar", 2, True, lambda b: b.neck / 2 + 2, lambda b: 5), P("Front facing", 2, False, lambda b: 10, lambda b: b.len), front("Front lining", extra=4, h=lambda b: b.len, fold=False, count=2), back("Back lining", extra=3), P("Welt pocket", 3, False, lambda b: 14, lambda b: 4)],
      ["6 buttons", "Fusible interfacing", "Lining fabric"], ("nehru jacket", "modi jacket", "bandhgala vest", "bundi")),
    G("coat", "Overcoat", "unisex", "outer", 5, 24.0, "overcoat", lambda b: b.hgt * 0.55,
      [front(extra=9, h=lambda b: b.len, fold=False, count=2), P("Back", 2, False, lambda b: b.C / 4 + 4, lambda b: b.len), P("Upper sleeve", 2, False, lambda b: b.U * 0.6 + 6, sleeve), P("Under sleeve", 2, False, lambda b: b.U * 0.45 + 6, lambda b: b.sl + 8), P("Collar", 2, True, lambda b: b.neck / 2 + 8, lambda b: 12), P("Front facing", 2, False, lambda b: 14, lambda b: b.len), front("Front lining", extra=6, h=lambda b: b.len - 4, fold=False, count=2), P("Back lining", 1, True, lambda b: b.C / 4 + 6, lambda b: b.len - 4), P("Pocket bag", 4, False, lambda b: 20, lambda b: 24)],
      ["Coat buttons", "Fusible weft interfacing", "Lining fabric", "Shoulder pads"], ("coat", "overcoat", "winter coat", "peacoat", "trench"), "long"),
    G("raincoat", "Raincoat", "unisex", "outer", 4, 12.0, "raincoat", lambda b: b.hgt * 0.52,
      [front(extra=7, h=lambda b: b.len, fold=False, count=2), back(extra=5), sleeves(extra=12), P("Hood side", 2, False, lambda b: b.hgt * 0.19, lambda b: b.hgt * 0.21), P("Hood centre", 1, False, lambda b: 10, lambda b: 60), P("Storm flap", 1, False, lambda b: 8, lambda b: b.len), P("Pocket flap", 2, False, lambda b: 18, lambda b: 8), P("Pocket", 2, False, lambda b: 18, lambda b: 22)],
      ["Seam sealing tape", "Snaps or a two-way zip", "Teflon or walking foot"], ("raincoat", "rain jacket", "mac"), "long"),
    G("kimono_jacket", "Kimono jacket", "unisex", "outer", 1, 3.0, "resort", lambda b: b.hgt * 0.42,
      [back(extra=6), front(extra=3, h=lambda b: b.len, fold=False, count=2), P("Sleeve", 2, False, lambda b: b.U * 1.8, lambda b: 35), P("Neckband", 1, False, lambda b: 12, lambda b: b.len * 2 + 20)],
      ["Matching thread"], ("kimono", "kimono jacket", "shrug", "kimono cardigan")),
    G("cape", "Cape", "unisex", "outer", 2, 3.0, "overcoat", lambda b: b.hgt * 0.45,
      [P("Cape quarter", 2, True, lambda b: b.len + b.neck / (2 * pi), lambda b: b.len + b.neck / (2 * pi)), P("Collar", 2, True, lambda b: b.neck / 2 + 2, lambda b: 8), P("Tie", 2, False, lambda b: 4, lambda b: 50)],
      ["Hook and eye or a clasp"], ("cape", "cloak", "poncho")),
    G("a_line_skirt", "A-line skirt", "women", "bottom", 2, 3.0, "skirt", lambda b: b.knee,
      [P("Front", 1, True, lambda b: b.H / 4 + b.len * 0.18, lambda b: b.len + 2), P("Back", 2, False, lambda b: b.H / 4 + b.len * 0.18 + 1.5, lambda b: b.len + 2), P("Waistband", 1, True, lambda b: b.W / 2 + 4, lambda b: 8)],
      ["Invisible zip 20 cm", "Hook and bar", "Waistband interfacing"], ("skirt", "a line skirt", "aline skirt")),
    G("pencil_skirt", "Pencil skirt", "women", "bottom", 3, 4.0, "office", lambda b: b.knee,
      [P("Front", 1, True, lambda b: b.H / 4 + 1, lambda b: b.len + 2), P("Back", 2, False, lambda b: b.H / 4 + 2, lambda b: b.len + 2), P("Waistband", 1, True, lambda b: b.W / 2 + 4, lambda b: 8), P("Front lining", 1, True, lambda b: b.H / 4 + 1, lambda b: b.len - 2), P("Back lining", 2, False, lambda b: b.H / 4 + 2, lambda b: b.len - 2)],
      ["Invisible zip 20 cm", "Hook and bar", "Lining fabric"], ("pencil skirt", "straight skirt", "office skirt")),
    G("circle_skirt", "Circle skirt", "women", "bottom", 2, 3.0, "skirt", lambda b: b.knee,
      [P("Skirt half", 2, True, lambda b: radius(b, b.len + 2), lambda b: radius(b, b.len + 2)), P("Waistband", 1, True, lambda b: b.W / 2 + 4, lambda b: 8)],
      ["Invisible zip 20 cm", "Hook and bar", "Narrow hem tape"], ("circle skirt", "skater skirt", "full skirt")),
    G("trousers", "Tailored trousers", "unisex", "bottom", 4, 8.0, "trousers", lambda b: b.wf - 3,
      [trouser_front(2), trouser_back(2), P("Waistband", 1, False, lambda b: b.W + 8, lambda b: 9), P("Pocket bag", 4, False, lambda b: 18, lambda b: 30), P("Fly shield", 1, False, lambda b: 8, lambda b: 22), P("Fly facing", 1, False, lambda b: 6, lambda b: 22), P("Belt loop strip", 1, False, lambda b: 4, lambda b: 60)],
      ["Trouser zip 18 cm", "Hook and bar", "Waistband interfacing", "Pocketing fabric"], ("trousers", "pants", "slacks", "chinos")),
    G("jeans", "Jeans", "unisex", "bottom", 4, 9.0, "jeans", lambda b: b.wf - 2,
      [trouser_front(1), trouser_back(1), P("Back yoke", 2, False, lambda b: b.H / 4 + 2, lambda b: 10), P("Waistband", 1, False, lambda b: b.W + 8, lambda b: 9), P("Back pocket", 2, False, lambda b: 15, lambda b: 17), P("Front pocket facing", 2, False, lambda b: 16, lambda b: 14), P("Pocket bag", 2, False, lambda b: 18, lambda b: 28), P("Coin pocket", 1, False, lambda b: 9, lambda b: 9), P("Fly shield", 1, False, lambda b: 8, lambda b: 20)],
      ["Jeans zip 18 cm", "Jeans button", "6 rivets", "Topstitching thread", "Denim needle"], ("jeans", "denim jeans", "denims")),
    G("shorts", "Shorts", "unisex", "bottom", 2, 3.0, "summer", lambda b: b.cd + 18,
      [trouser_front(3), trouser_back(3), P("Waistband casing", 1, False, lambda b: b.H + 6, lambda b: 9), P("Pocket bag", 4, False, lambda b: 16, lambda b: 24)],
      ["Elastic 3 cm wide, waist length", "Optional drawcord"], ("shorts", "bermuda", "half pants")),
    G("joggers", "Joggers", "unisex", "bottom", 2, 3.0, "lounge", lambda b: b.wf - 6,
      [trouser_front(2), trouser_back(2), P("Waistband", 1, True, lambda b: b.H * 0.9 / 2, lambda b: 12), P("Rib cuff", 2, False, lambda b: 22, lambda b: 14), P("Pocket bag", 4, False, lambda b: 16, lambda b: 24)],
      ["Elastic 3 cm wide", "Drawcord 150 cm", "2 eyelets", "Stretch needle"], ("joggers", "track pants", "sweatpants", "trackpants")),
    G("leggings", "Leggings", "women", "bottom", 2, 2.0, "yoga", lambda b: b.wf - 2,
      [P("Leg", 2, False, lambda b: b.H * 0.52, lambda b: b.len + 3), P("Waistband", 1, True, lambda b: b.H * 0.85 / 2, lambda b: 10)],
      ["Elastic 2.5 cm", "Stretch needle", "Stretch thread or a serger"], ("leggings", "tights", "yoga pants")),
    G("palazzo", "Palazzo pants", "women", "bottom", 2, 3.0, "salwar", lambda b: b.wf,
      [trouser_front(12), trouser_back(12), P("Waist casing", 1, False, lambda b: b.H + 8, lambda b: 10)],
      ["Elastic 3 cm wide"], ("palazzo", "palazzos", "wide leg pants", "wide leg trousers")),
    G("salwar", "Salwar", "women", "bottom", 2, 3.0, "salwar", lambda b: b.wf - 4,
      [P("Leg", 2, False, lambda b: b.H / 2 + 20, lambda b: b.len), P("Kali gusset", 2, False, lambda b: 20, lambda b: b.len * 0.6), P("Ankle band", 2, False, lambda b: 30, lambda b: 8)],
      ["Drawstring (nada) 120 cm"], ("salwar", "shalwar", "patiala")),
    G("churidar", "Churidar", "women", "bottom", 3, 4.0, "salwar", lambda b: b.wf + 25,
      [P("Leg", 2, False, lambda b: b.H / 4 + 10, lambda b: b.len, "bias"), P("Gusset", 2, False, lambda b: 14, lambda b: 14), P("Waist casing", 1, False, lambda b: b.H + 10, lambda b: 8)],
      ["Drawstring 120 cm", "Small hooks for the ankle opening"], ("churidar", "churidaar", "chudidar")),
    G("dhoti_pants", "Dhoti pants", "unisex", "bottom", 3, 4.0, "salwar", lambda b: b.wf * 0.85,
      [P("Front leg", 2, False, lambda b: b.H / 4 + 25, lambda b: b.len), P("Back leg", 2, False, lambda b: b.H / 4 + b.H / 10 + 4, lambda b: b.len), P("Waistband casing", 1, False, lambda b: b.H + 6, lambda b: 10), P("Ankle band", 2, False, lambda b: 28, lambda b: 8)],
      ["Elastic 3 cm wide"], ("dhoti", "dhoti pants", "dhoti salwar")),
    G("cargo_pants", "Cargo trousers", "unisex", "bottom", 4, 10.0, "workwear", lambda b: b.wf - 3,
      [trouser_front(3), trouser_back(3), P("Waistband", 1, False, lambda b: b.W + 8, lambda b: 9), P("Cargo pocket", 2, False, lambda b: 20, lambda b: 22), P("Pocket flap", 2, False, lambda b: 20, lambda b: 8), P("Pocket bag", 4, False, lambda b: 18, lambda b: 30), P("Fly shield", 1, False, lambda b: 8, lambda b: 22)],
      ["Trouser zip 18 cm", "Button or snap", "Velcro or snaps for the flaps"], ("cargo", "cargo pants", "combat trousers")),
    G("shift_dress", "Shift dress", "women", "dress", 3, 5.0, "dress", lambda b: b.hgt * 0.55,
      [P("Front", 1, True, lambda b: max(b.C, b.H) / 4 + 2, lambda b: b.len + 2), P("Back", 2, False, lambda b: max(b.C, b.H) / 4 + 2.5, lambda b: b.len), P("Front neck facing", 1, True, lambda b: 12, lambda b: 10), P("Back neck facing", 2, False, lambda b: 8, lambda b: 10), P("Armhole facing", 4, False, lambda b: 8, lambda b: 22)],
      ["Invisible zip 55 cm", "Light interfacing"], ("shift dress", "sheath dress", "straight dress")),
    G("wrap_dress", "Wrap dress", "women", "dress", 3, 5.0, "dress", lambda b: b.hgt * 0.62,
      [P("Front bodice", 2, False, lambda b: b.C / 4 + b.C / 8 + 4, lambda b: b.bl + 6), back("Back bodice", extra=2, h=lambda b: b.bl + 2), P("Front skirt", 2, False, lambda b: b.H / 4 + b.H / 8 + 8, lambda b: b.len - b.bl + 4), P("Back skirt", 1, True, lambda b: b.H / 4 + 6, lambda b: b.len - b.bl + 4), sleeves(extra=4), P("Tie", 2, False, lambda b: 6, lambda b: 90), P("Neck binding", 1, False, lambda b: 4, lambda b: 130)],
      ["Snap at the inner wrap"], ("wrap dress", "wrap", "faux wrap"), "short"),
    G("a_line_dress", "A-line dress", "women", "dress", 3, 6.0, "dress", lambda b: b.hgt * 0.58,
      [front("Bodice front", extra=2, h=lambda b: b.bl + 2), back("Bodice back", extra=2.5, h=lambda b: b.bl + 2, fold=False, count=2), P("Skirt front", 1, True, lambda b: b.H / 4 + b.len * 0.2, lambda b: b.len - b.bl + 3), P("Skirt back", 2, False, lambda b: b.H / 4 + b.len * 0.2 + 1.5, lambda b: b.len - b.bl + 3), sleeves(extra=4), P("Neck facing", 2, True, lambda b: 12, lambda b: 10)],
      ["Invisible zip 55 cm", "Light interfacing"], ("dress", "a line dress", "day dress", "frock"), "cap"),
    G("maxi_dress", "Maxi dress", "women", "dress", 3, 6.0, "resort", lambda b: b.hgt * 0.82,
      [front("Bodice front", extra=2, h=lambda b: b.bl + 2), back("Bodice back", extra=2.5, h=lambda b: b.bl + 2), P("Skirt front", 1, True, lambda b: b.H / 4 * 1.6, lambda b: b.len - b.bl + 4), P("Skirt back", 1, True, lambda b: b.H / 4 * 1.6, lambda b: b.len - b.bl + 4), P("Strap", 2, False, lambda b: 4, lambda b: 45), P("Bodice lining", 2, True, lambda b: b.C / 4 + 2.5, lambda b: b.bl + 2)],
      ["Invisible zip 35 cm (side seam)"], ("maxi", "maxi dress", "long dress", "sundress")),
    G("slip_dress", "Slip dress", "women", "dress", 3, 4.0, "date", lambda b: b.hgt * 0.58,
      [P("Front", 1, False, lambda b: max(b.C, b.H) / 2 + 6, lambda b: b.len + 2, "bias"), P("Back", 1, False, lambda b: max(b.C, b.H) / 2 + 6, lambda b: b.len + 2, "bias"), P("Strap", 2, False, lambda b: 3, lambda b: 45, "bias"), P("Bias binding", 1, False, lambda b: 4, lambda b: b.C * 1.2, "bias")],
      ["Fine needle", "Silk pins", "Tissue paper for slippery fabric"], ("slip dress", "bias dress", "satin dress")),
    G("shirt_dress", "Shirt dress", "women", "dress", 4, 8.0, "dress", lambda b: b.hgt * 0.60,
      [front(extra=4, h=lambda b: b.len + 4, fold=False, count=2), back(extra=3), P("Yoke", 2, True, lambda b: b.shoulder / 2 + 2, lambda b: 12), sleeves(extra=10), P("Collar", 2, True, lambda b: b.neck / 2 + 3, lambda b: 9), P("Collar stand", 2, True, lambda b: b.neck / 2 + 3, lambda b: 7), P("Sleeve band", 2, False, lambda b: b.U + 4, lambda b: 8), P("Belt", 1, False, lambda b: 6, lambda b: 130)],
      ["12 buttons", "Light fusible interfacing"], ("shirt dress", "shirtdress", "shirtwaist"), "elbow"),
    G("anarkali", "Anarkali", "women", "dress", 4, 10.0, "festive", lambda b: b.hgt * 0.72,
      [front("Bodice front", extra=2, h=lambda b: b.bl), back("Bodice back", extra=2, h=lambda b: b.bl), P("Kali panel", 8, False, lambda b: b.len * 3 / 8 + 3, lambda b: b.len - b.bl + 4), P("Sleeve", 2, False, lambda b: b.U + 4, lambda b: b.sl), front("Bodice lining", extra=2, h=lambda b: b.bl, count=2), P("Neck facing", 2, True, lambda b: 13, lambda b: 11)],
      ["Hooks or an invisible zip 35 cm", "Lining fabric", "Optional can-can for flare"], ("anarkali", "anarkali suit", "anarkali dress"), "long"),
    G("jumpsuit", "Jumpsuit", "women", "dress", 4, 9.0, "dress", lambda b: b.bl + b.wf,
      [front("Bodice front", extra=2, h=lambda b: b.bl + 2), back("Bodice back", extra=2.5, h=lambda b: b.bl + 2, fold=False, count=2), P("Front leg", 2, False, lambda b: b.H / 4 + b.H / 16 + 4, lambda b: b.wf + 4), P("Back leg", 2, False, lambda b: b.H / 4 + b.H / 10 + 4, lambda b: b.wf + 6), P("Waist tie", 1, False, lambda b: 6, lambda b: 120), P("Neck facing", 2, True, lambda b: 12, lambda b: 10)],
      ["Invisible zip 55 cm", "Light interfacing"], ("jumpsuit", "playsuit", "romper suit", "boiler suit")),
    G("lehenga", "Lehenga skirt", "women", "ethnic", 4, 10.0, "lehenga", lambda b: b.wf + 2,
      [P("Kali panel", 8, False, lambda b: b.len * 2.6 / 8 + 3, lambda b: b.len + 4), P("Lining kali", 8, False, lambda b: b.len * 2.6 / 8 + 3, lambda b: b.len), P("Waistband", 1, False, lambda b: b.W + 8, lambda b: 10)],
      ["Drawstring with tassels (latkan) or a zip 20 cm", "Lining fabric", "Optional can-can net", "Hem facing or horsehair braid"], ("lehenga", "ghagra", "lehnga", "chaniya")),
    G("sherwani", "Sherwani", "men", "ethnic", 5, 22.0, "groom", lambda b: b.hgt * 0.62,
      [front(extra=5, h=lambda b: b.len, fold=False, count=2), back(extra=4), P("Upper sleeve", 2, False, lambda b: b.U * 0.6 + 4, sleeve), P("Under sleeve", 2, False, lambda b: b.U * 0.45 + 4, lambda b: b.sl + 8), P("Mandarin collar", 2, True, lambda b: b.neck / 2 + 2, lambda b: 5), P("Front facing", 2, False, lambda b: 12, lambda b: b.len), front("Front lining", extra=5, h=lambda b: b.len - 2, fold=False, count=2), back("Back lining", extra=4, h=lambda b: b.len - 2), P("Pocket bag", 2, False, lambda b: 18, lambda b: 22)],
      ["7 decorative buttons", "Fusible canvas", "Lining fabric", "Shoulder pads"], ("sherwani", "achkan", "bandhgala"), "long"),
    G("pajama_pants", "Pyjama pants", "unisex", "sleep", 1, 2.0, "sleepwear", lambda b: b.wf,
      [trouser_front(5), trouser_back(5), P("Pocket", 2, False, lambda b: 16, lambda b: 18)],
      ["Elastic 2.5 cm wide", "Optional drawcord"], ("pyjama", "pajama", "pyjamas", "pajamas", "pj", "lounge pants")),
    G("robe", "Robe", "unisex", "sleep", 2, 4.0, "lounge", lambda b: b.hgt * 0.65,
      [back(extra=10, h=lambda b: b.len), front(extra=6, h=lambda b: b.len, fold=False, count=2), P("Sleeve", 2, False, lambda b: b.U * 1.6, lambda b: b.arm * 0.75), P("Band", 1, False, lambda b: 14, lambda b: b.len * 2 + b.neck / 2 + 10), P("Belt", 1, False, lambda b: 10, lambda b: 170), P("Pocket", 2, False, lambda b: 20, lambda b: 22)],
      ["Matching thread"], ("robe", "bathrobe", "dressing gown", "housecoat")),
    G("kids_frock", "Child's frock", "kids", "kids", 2, 3.0, "kids", lambda b: b.hgt * 0.45,
      [front("Bodice front", extra=2, h=lambda b: b.bl + 2), back("Bodice back", extra=3, h=lambda b: b.bl + 2, fold=False, count=2), P("Skirt", 2, True, lambda b: b.H * 0.9, lambda b: b.len - b.bl + 4), P("Puff sleeve", 2, False, lambda b: b.U * 1.5, lambda b: 14), P("Neck facing", 2, True, lambda b: 10, lambda b: 8)],
      ["4 small buttons", "Elastic 6 mm for the sleeves"], ("frock", "kids frock", "girls dress", "party frock", "baby frock")),
    G("baby_romper", "Baby romper", "kids", "kids", 2, 3.0, "baby", lambda b: b.hgt * 0.40,
      [front(extra=3, h=lambda b: b.len + 6), back(extra=4, h=lambda b: b.len + 8), sleeves(extra=4), P("Neck binding", 1, False, lambda b: 4, lambda b: b.neck * 1.4), P("Leg binding", 2, False, lambda b: 4, lambda b: b.H * 0.5), P("Snap tape", 1, False, lambda b: 3, lambda b: b.H * 0.6)],
      ["Snap tape or 6 snaps", "Ballpoint needle"], ("romper", "onesie", "babygrow", "baby suit"), "short"),
    G("apron", "Apron", "unisex", "accessory", 1, 1.5, "chef", lambda b: b.knee,
      [P("Bib", 1, True, lambda b: 15, lambda b: 28), P("Skirt", 1, True, lambda b: b.H / 4 + 15, lambda b: b.len), P("Neck strap", 1, False, lambda b: 5, lambda b: 60), P("Tie", 2, False, lambda b: 6, lambda b: 80), P("Pocket", 1, False, lambda b: 30, lambda b: 18)],
      ["D-rings for an adjustable neck strap (optional)"], ("apron", "pinafore", "kitchen apron")),
    G("tote_bag", "Tote bag", "unisex", "accessory", 1, 2.0, "bag", lambda b: 45,
      [P("Bag body", 2, False, lambda b: 42, lambda b: 52), P("Lining", 2, False, lambda b: 42, lambda b: 52), P("Handle", 2, False, lambda b: 10, lambda b: 65), P("Inner pocket", 1, False, lambda b: 22, lambda b: 20)],
      ["Medium fusible interfacing", "Magnetic snap (optional)"], ("tote", "tote bag", "bag", "shopping bag", "jhola")),
    G("dupatta", "Dupatta, stole or scarf", "unisex", "accessory", 1, 1.0, "shawl", lambda b: 225,
      [P("Dupatta", 1, False, lambda b: 100, lambda b: b.len)],
      ["Tassels or lace for the ends (optional)", "Rolled-hem foot"], ("dupatta", "stole", "scarf", "shawl", "chunni")),
]
