"""The units of the Global Integrated Power Tracker of Global Energy Monitor, read from its workbook
(too large for the reader of scripts/lib/xlsx.mjs) into a compact list for scripts/data/energy.mjs.

Records the tracker took from TransitionZero's Solar Asset Mapper (a "TZ ID" among their other
identifiers) are under CC BY-NC 4.0, unlike the rest (CC BY 4.0): they are left out.

  data/raw/gem-energy/power.xlsx -> data/raw/gem-energy/power.json

Usage: python scripts/python/build_power.py
"""
import json
import pathlib
import re
import xml.etree.ElementTree as ET
import zipfile

DIR = pathlib.Path(__file__).resolve().parents[2] / "data" / "raw" / "gem-energy"
NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"


def book(path):
    z = zipfile.ZipFile(path)
    shared = []
    with z.open("xl/sharedStrings.xml") as f:
        for _, el in ET.iterparse(f):
            if el.tag == NS + "si":
                shared.append("".join(t.text or "" for t in el.iter(NS + "t")))
                el.clear()
    rels = {r.get("Id"): r.get("Target").lstrip("/") for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))}
    sheets = {s.get("name"): rels[s.get(REL)] for s in ET.fromstring(z.read("xl/workbook.xml")).iter(NS + "sheet")}
    return z, shared, {k: v if v.startswith("xl/") else "xl/" + v for k, v in sheets.items()}


def rows(z, shared, path):
    """The rows of a sheet as dictionaries keyed by its header."""
    head = None
    with z.open(path) as f:
        for _, el in ET.iterparse(f):
            if el.tag != NS + "row":
                continue
            cells = {}
            for c in el.iter(NS + "c"):
                col = re.match(r"[A-Z]+", c.get("r")).group()
                kind, v = c.get("t"), c.find(NS + "v")
                if kind == "inlineStr":
                    cells[col] = "".join(t.text or "" for t in c.iter(NS + "t"))
                elif v is not None:
                    cells[col] = shared[int(v.text)] if kind == "s" else v.text
            el.clear()
            if head is None:
                head = {col: " ".join(str(name).split()) for col, name in cells.items()}
            else:
                yield {name: cells.get(col, "") for col, name in head.items()}


def year_of(text):
    """A start year as the tracker writes it, or None."""
    found = re.match(r"\s*(1[89]\d\d|20\d\d)", text)
    return int(found.group(1)) if found else None


def main():
    z, shared, sheets = book(DIR / "power.xlsx")
    countries = {r["GEM Standard Country Name/Area"]: r["ISO-alpha2 Code"] for r in rows(z, shared, sheets["Regions, area, and countries"]) if r["ISO-alpha2 Code"]}
    units, skipped = [], 0
    for r in rows(z, shared, sheets["Power facilities"]):
        if "TZ" in r.get("Other IDs (unit/phase)", "") or "TZ" in r.get("Other IDs (location)", ""):
            skipped += 1
            continue
        try:
            mw, lat, lon = float(r["Capacity (MW)"]), float(r["Latitude"]), float(r["Longitude"])
        except ValueError:
            continue
        units.append([r["Type"], r["Status"].lower(), mw, round(lon, 2), round(lat, 2), r["GEM location ID"], r["Plant / Project name"], r["Country/area"], r["Fuel (combustion only)"], year_of(r.get("Start year", "")), r.get("Owner(s)", "")])
    if len(units) < 100_000:
        raise ValueError(f"power: only {len(units)} units read")
    (DIR / "power.json").write_text(json.dumps({"countries": countries, "units": units, "skipped": skipped}, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    print(f"[worldshift] power: {len(units):,} units, {skipped:,} left out as non-commercial (TransitionZero)")


if __name__ == "__main__":
    main()
