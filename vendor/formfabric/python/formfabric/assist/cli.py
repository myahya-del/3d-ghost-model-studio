from __future__ import annotations

import argparse
import json
import sys

from .common import AssistError
from .fabrics import BUDGETS, CARES, DRAPES, STRETCH
from .patterns import FITS, WHO
from .render import TITLE, render
from .sizes import CATEGORIES, LETTERS, SYSTEMS
from .tools import call


def parser(prog: str = "formfabric assist") -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog=prog, description=f"{TITLE}: size predictor, size charts, fabric recommender, text to pattern and fabric to buy. With no command it opens a menu.")
    p.add_argument("--json", action="store_true", help="print the full answer as JSON")
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--json", action="store_true", default=argparse.SUPPRESS, help="print the full answer as JSON")
    sub = p.add_subparsers(dest="cmd")

    s = sub.add_parser("size", help="predict a size from measurements", parents=[common])
    s.add_argument("--category", "-c", choices=list(CATEGORIES), default="women_tops")
    for name in ("height", "chest", "waist", "hip", "inseam"):
        s.add_argument(f"--{name}", type=float)
    s.add_argument("--bust", type=float, dest="chest", help="same as --chest")
    s.add_argument("--weight", type=float, help="kg; used only when no chest, waist or hip is given")
    s.add_argument("--fit", choices=list(FITS), default="regular")
    s.add_argument("--system", choices=list(SYSTEMS))
    s.add_argument("--unit", choices=["cm", "in"], default="cm")

    c = sub.add_parser("chart", help="print a whole size chart", parents=[common])
    c.add_argument("--category", "-c", choices=list(CATEGORIES), default="women_tops")
    c.add_argument("--system", "-s", choices=list(SYSTEMS), default="INT")
    c.add_argument("--unit", choices=["cm", "in"], default="cm")

    f = sub.add_parser("fabric", help="recommend fabrics for a use", parents=[common])
    f.add_argument("text", nargs="*", help="what it is for, for example: monsoon office kurta")
    f.add_argument("--budget", choices=list(BUDGETS))
    f.add_argument("--care", choices=list(CARES))
    f.add_argument("--stretch", choices=list(STRETCH))
    f.add_argument("--drape", choices=list(DRAPES))
    f.add_argument("--eco", action="store_true")
    f.add_argument("--top", type=int, default=3)

    for name, helptext in (("pattern", "turn a request into a sewing plan"), ("yardage", "how much fabric to buy")):
        t = sub.add_parser(name, help=helptext, parents=[common])
        t.add_argument("garment", nargs="*", help="what to make, for example: make a blouse in size M")
        t.add_argument("--who", choices=list(WHO))
        t.add_argument("--size", choices=list(LETTERS))
        t.add_argument("--height", type=float)
        if name == "pattern":
            for m in ("chest", "waist", "hip", "length"):
                t.add_argument(f"--{m}", type=float)
            t.add_argument("--fabric")
        t.add_argument("--fit", choices=list(FITS))
        t.add_argument("--fabric-width", type=float, dest="fabric_width")
        t.add_argument("--seam-allowance", type=float, dest="seam_allowance", default=1.5)
        t.add_argument("--unit", choices=["cm", "in"], default="cm")

    k = sub.add_parser("list", help="list size categories, systems, fabric uses, fabrics and garments", parents=[common])
    k.add_argument("which", nargs="?", default="all", choices=["all", "sizes", "uses", "fabrics", "garments"])
    sub.add_parser("menu", help="the interactive menu")
    return p


def to_call(ns: argparse.Namespace) -> tuple[str, dict]:
    raw = {k: v for k, v in vars(ns).items() if k not in ("cmd", "json") and v is not None}
    if ns.cmd == "size":
        return "assist_size", raw
    if ns.cmd == "chart":
        return "assist_size_chart", raw
    if ns.cmd == "fabric":
        raw["text"] = " ".join(raw.get("text") or [])
        if not raw.get("eco"):
            raw.pop("eco", None)
        return "assist_fabric", raw
    if ns.cmd in ("pattern", "yardage"):
        raw["garment"] = " ".join(raw.get("garment") or [])
        return f"assist_{ns.cmd}", raw
    return "assist_catalogue", {"list": raw.get("which", "all")}


def ask(prompt: str, read=input) -> str:
    try:
        return read(prompt).strip()
    except EOFError:
        return "q"


def menu(read=input, write=print, once: str | None = None) -> int:
    write(f"\n{TITLE}")
    while True:
        if once:
            pick = once
        else:
            write("\n  1. Size predictor\n  2. Size chart\n  3. Fabric recommender\n  4. Text to pattern\n  5. Fabric to buy\n  6. What it knows\n  q. Quit")
            pick = ask("Choose 1 to 6, or q: ", read).lower()
        if pick in ("q", "quit", "exit", "7"):
            write("Thanks for using the formfabric assistant.")
            return 0
        try:
            if pick == "1":
                cat = ask(f"Category ({', '.join(CATEGORIES)}) [women_tops]: ", read) or "women_tops"
                unit = ask("Unit, cm or in [cm]: ", read) or "cm"
                args = {"category": cat, "unit": unit}
                for name in ("height", "chest", "waist", "hip"):
                    v = ask(f"{name.capitalize()} (blank to skip): ", read)
                    if v:
                        args[name] = v
                if not any(k in args for k in ("chest", "waist", "hip")):
                    w = ask("Weight in kg, for an estimate (blank to skip): ", read)
                    if w:
                        args["weight"] = w
                args["fit"] = ask("Fit, slim, regular or relaxed [regular]: ", read) or "regular"
                write(render(call("assist_size", args)))
            elif pick == "2":
                cat = ask(f"Category ({', '.join(CATEGORIES)}) [women_tops]: ", read) or "women_tops"
                system = ask(f"System ({', '.join(SYSTEMS)}) [INT]: ", read) or "INT"
                write(render(call("assist_size_chart", {"category": cat, "system": system})))
            elif pick == "3":
                text = ask("What is it for? (for example: summer, wedding, monsoon office kurta): ", read)
                budget = ask("Budget, low, medium or high (blank for any): ", read)
                args = {"text": text}
                if budget:
                    args["budget"] = budget
                write(render(call("assist_fabric", args)))
            elif pick == "4":
                text = ask("What do you want to make? (for example: make a blouse in size M): ", read)
                width = ask("Fabric width in cm [150]: ", read)
                args = {"garment": text}
                if width:
                    args["fabric_width"] = width
                write(render(call("assist_pattern", args)))
            elif pick == "5":
                text = ask("Which garment? ", read)
                width = ask("Fabric width in cm [150]: ", read)
                args = {"garment": text}
                if width:
                    args["fabric_width"] = width
                write(render(call("assist_yardage", args)))
            elif pick == "6":
                write(render(call("assist_catalogue", {})))
            else:
                write("Please choose 1 to 6, or q.")
        except AssistError as exc:
            write(f"Not quite: {exc}")
            if once:
                return 1
        if once:
            return 0


ONE = {"size": "1", "chart": "2", "fabric": "3", "pattern": "4", "yardage": "5", "list": "6"}


def script(cmd: str, argv: list[str], prog: str) -> int:
    if argv:
        return main([cmd, *argv], prog=prog)
    return menu(once=ONE[cmd])


def main(argv: list[str] | None = None, prog: str = "formfabric assist") -> int:
    p = parser(prog)
    ns = p.parse_args(argv)
    if ns.cmd in (None, "menu"):
        return menu()
    name, args = to_call(ns)
    try:
        result = call(name, args)
    except AssistError as exc:
        print(f"formfabric assistant: {exc}", file=sys.stderr)
        return 1
    if ns.json:
        print(json.dumps(result, indent=2, ensure_ascii=False))
    else:
        sys.stdout.write(render(result))
    return 0
