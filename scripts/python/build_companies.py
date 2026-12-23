"""The maps of companies and stock exchanges. Each command writes one file into data/raw/layers/out.

  giants      the register of the 500 largest multinationals (OECD and UN, MEIP) -> multinationals.json: the city of the headquarters
              (from the address in the Global LEI Index, or HEADS below), sector, revenue, people and where the subsidiaries are.
              Needs openpyxl.
  bourses     the calendars of the stock exchanges of the library exchange_calendars (Apache 2.0) -> bourses.json: their usual hours and
              the days they are closed or close early. Needs exchange_calendars.

Usage: python scripts/python/build_companies.py NAME
"""
import csv
import io
import json
import re
import sys
import unicodedata
import zipfile
from collections import Counter
from datetime import date
from pathlib import Path

RAW = Path(__file__).resolve().parents[2] / "data" / "raw"
OUT = RAW / "layers" / "out"
csv.field_size_limit(10 ** 8)


def save(name, data):
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"{name}.json").write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf8")


def lei_rows(name, *columns):
    """The columns asked for of a golden copy of the index, row by row."""
    with zipfile.ZipFile(RAW / "gleif" / name) as z, z.open(z.namelist()[0]) as f:
        reader = csv.reader(io.TextIOWrapper(f, encoding="utf-8", newline=""))
        head = next(reader)
        at = [head.index(c) for c in columns]
        for r in reader:
            yield [r[i] for i in at]


# ── The 500 largest multinationals ──────────────────────────────────────────

SECTORS = ["Financials", "Technology", "Industrials", "Consumer Cyclicals", "Healthcare", "Energy", "Consumer Non-Cyclicals", "Basic Materials", "Utilities", "Real Estate"]
# headquarters the index leaves out or gives as the address of an agent: company -> "City", "City, state" or [city, longitude, latitude]
HEADS = json.loads((Path(__file__).parent / "headquarters.json").read_text(encoding="utf8"))


# the everyday name of a company where cutting "Inc", "Co Ltd" and the like from the legal one is not enough
NAMES = json.loads((Path(__file__).parent / "companynames.json").read_text(encoding="utf8"))
FORMS = re.compile(r"(?:,? (?:Inc|Corp|Corporation|Co|Company|Ltd|PLC|plc|AG|SE|SA|NV|ASA|SpA|AS|AB|PJSC|SJSC|QPSC|KSCP|PAO|Tbk PT|PT Tbk|LP)\.?)+$")


def plain(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return " ".join(re.sub(r"[^a-z ]", " ", s).split())


def giants():
    import openpyxl
    folder = RAW / "mne"
    book = openpyxl.load_workbook(folder / "OECD_UNSD_MEIP_MNE-Indicators_2024.xlsx", read_only=True)
    firms = {r[0]: list(r[1:7]) for r in book["MNE Indicators"].iter_rows(min_row=2, values_only=True) if r[0]}
    register = openpyxl.load_workbook(folder / "OECD_UNSD_MEIP_Global-Register_2024.xlsx", read_only=True)
    lands, leis = {}, {}
    two = {r[1]: r[0] for r in register["Country_Code_mapping"].iter_rows(min_row=2, values_only=True) if r[0] and r[1]}  # the last row is a footnote
    for r in register["Group Register"].iter_rows(min_row=2, values_only=True):
        if not r[0]:
            continue
        lands.setdefault(r[0], Counter())[two.get(r[2], r[2])] += 1
        found = re.search(r"record/(\w{20})", str(r[6] or ""))
        if r[1] == "MNE Head" and found:
            leis.setdefault(found[1], r[0])
    home = {}
    for lei, city, region, land in lei_rows("lei2.zip", "LEI", "Entity.HeadquartersAddress.City", "Entity.HeadquartersAddress.Region", "Entity.HeadquartersAddress.Country"):
        if lei in leis:
            home[leis[lei]] = (city, region, land)
    cities = {}
    with zipfile.ZipFile(RAW / "geonames" / "cities15000.zip") as z, z.open("cities15000.txt") as f:
        for line in io.TextIOWrapper(f, encoding="utf-8"):
            c = line.rstrip("\n").split("\t")
            for n in {c[1], c[2], *c[3].split(",")}:
                cities.setdefault((c[8], plain(n)), []).append((int(c[14]), c[10], c[1], float(c[5]), float(c[4])))
    rows, lost = [], []
    for name, (land, sector, people, revenue, research, profit) in firms.items():
        land = two[land]
        at = HEADS.get(name)
        if isinstance(at, str) or (not at and name in home):
            city, region, country = (at.split(", ")[0], f"US-{at.split(', ')[-1]}", land) if at else home[name]
            at = None
            found = [c for c in cities.get((country, plain(city)), []) if country != "US" or region == f"US-{c[1]}"]
            if found and country == land:
                at = list(max(found)[2:])
        if not at:
            lost.append((name, land, home.get(name)))
            continue
        number = lambda v: v if isinstance(v, (int, float)) else None
        money = lambda v: None if number(v) is None else round(v / 1e6)
        where = lands.get(name, Counter())
        rows.append([round(at[1], 3), round(at[2], 3), name, land, at[0], SECTORS.index(sector), money(revenue), money(profit), number(people), sum(where.values()), [[c, n] for c, n in where.most_common() if c], money(research), NAMES.get(name) or FORMS.sub("", name)])
    if lost:
        (folder / "lost.json").write_text(json.dumps(lost, ensure_ascii=False, indent=0), encoding="utf8")
        print(len(lost), "headquarters without a place; see lost.json")
    rows.sort(key=lambda r: -(r[6] or 0))
    save("multinationals", {"cols": ["lon", "lat", "name", "country", "city", "sector", "revenue", "profit", "people", "subsidiaries", "lands", "research", "known"], "sectors": SECTORS, "rows": rows})
    print(f"[worldshift] multinationals: {len(rows)}")


# ── The hours of the stock exchanges ────────────────────────────────────────

# code of the calendar, name, city, country, longitude, latitude, time zone of the place
EXCHANGES = [
    ("XNYS", "NYSE, Nasdaq", "New York", "US", -74.01, 40.71, "America/New_York"), ("XTSE", "Toronto Stock Exchange", "Toronto", "CA", -79.38, 43.65, "America/Toronto"),
    ("XMEX", "Bolsa Mexicana de Valores", "Mexico City", "MX", -99.17, 19.43, "America/Mexico_City"), ("XBOG", "Bolsa de Valores de Colombia", "Bogotá", "CO", -74.07, 4.61, "America/Bogota"),
    ("XLIM", "Bolsa de Valores de Lima", "Lima", "PE", -77.03, -12.05, "America/Lima"), ("XSGO", "Bolsa de Santiago", "Santiago", "CL", -70.65, -33.44, "America/Santiago"),
    ("XBUE", "Bolsas y Mercados Argentinos", "Buenos Aires", "AR", -58.37, -34.6, "America/Argentina/Buenos_Aires"), ("BVMF", "B3", "São Paulo", "BR", -46.63, -23.55, "America/Sao_Paulo"),
    ("XBDA", "Bermuda Stock Exchange", "Hamilton", "BM", -64.78, 32.29, "Atlantic/Bermuda"), ("XICE", "Nasdaq Iceland", "Reykjavik", "IS", -21.9, 64.14, "Atlantic/Reykjavik"),
    ("XLON", "London Stock Exchange", "London", "GB", -0.1, 51.51, "Europe/London"), ("XDUB", "Euronext Dublin", "Dublin", "IE", -6.26, 53.34, "Europe/Dublin"),
    ("XLIS", "Euronext Lisbon", "Lisbon", "PT", -9.14, 38.72, "Europe/Lisbon"), ("XMAD", "Bolsa de Madrid", "Madrid", "ES", -3.7, 40.42, "Europe/Madrid"),
    ("XPAR", "Euronext Paris", "Paris", "FR", 2.34, 48.87, "Europe/Paris"), ("XBRU", "Euronext Brussels", "Brussels", "BE", 4.35, 50.85, "Europe/Brussels"),
    ("XAMS", "Euronext Amsterdam", "Amsterdam", "NL", 4.9, 52.37, "Europe/Amsterdam"), ("XLUX", "Luxembourg Stock Exchange", "Luxembourg", "LU", 6.13, 49.61, "Europe/Luxembourg"),
    ("XETR", "Xetra", "Frankfurt", "DE", 8.68, 50.11, "Europe/Berlin"), ("XSWX", "SIX Swiss Exchange", "Zurich", "CH", 8.54, 47.37, "Europe/Zurich"),
    ("XMIL", "Borsa Italiana", "Milan", "IT", 9.19, 45.46, "Europe/Rome"), ("XWBO", "Wiener Börse", "Vienna", "AT", 16.37, 48.21, "Europe/Vienna"),
    ("XPRA", "Prague Stock Exchange", "Prague", "CZ", 14.42, 50.09, "Europe/Prague"), ("XBRA", "Bratislava Stock Exchange", "Bratislava", "SK", 17.11, 48.15, "Europe/Bratislava"),
    ("XBUD", "Budapest Stock Exchange", "Budapest", "HU", 19.04, 47.5, "Europe/Budapest"), ("XLJU", "Ljubljana Stock Exchange", "Ljubljana", "SI", 14.51, 46.05, "Europe/Ljubljana"),
    ("XZAG", "Zagreb Stock Exchange", "Zagreb", "HR", 15.98, 45.81, "Europe/Zagreb"), ("XBEL", "Belgrade Stock Exchange", "Belgrade", "RS", 20.47, 44.8, "Europe/Belgrade"),
    ("XBSE", "Bucharest Stock Exchange", "Bucharest", "RO", 26.11, 44.43, "Europe/Bucharest"), ("ASEX", "Athens Stock Exchange", "Athens", "GR", 23.73, 37.98, "Europe/Athens"),
    ("XWAR", "Warsaw Stock Exchange", "Warsaw", "PL", 21.01, 52.23, "Europe/Warsaw"), ("XCSE", "Nasdaq Copenhagen", "Copenhagen", "DK", 12.57, 55.68, "Europe/Copenhagen"),
    ("XOSL", "Oslo Børs", "Oslo", "NO", 10.75, 59.91, "Europe/Oslo"), ("XSTO", "Nasdaq Stockholm", "Stockholm", "SE", 18.07, 59.33, "Europe/Stockholm"),
    ("XHEL", "Nasdaq Helsinki", "Helsinki", "FI", 24.94, 60.17, "Europe/Helsinki"), ("XTAL", "Nasdaq Tallinn", "Tallinn", "EE", 24.75, 59.44, "Europe/Tallinn"),
    ("XRIS", "Nasdaq Riga", "Riga", "LV", 24.11, 56.95, "Europe/Riga"), ("XLIT", "Nasdaq Vilnius", "Vilnius", "LT", 25.28, 54.69, "Europe/Vilnius"),
    ("XMOS", "Moscow Exchange", "Moscow", "RU", 37.62, 55.75, "Europe/Moscow"), ("XIST", "Borsa Istanbul", "Istanbul", "TR", 28.95, 41.01, "Europe/Istanbul"),
    ("XCYS", "Cyprus Stock Exchange", "Nicosia", "CY", 33.36, 35.17, "Asia/Nicosia"), ("XTAE", "Tel Aviv Stock Exchange", "Tel Aviv", "IL", 34.78, 32.08, "Asia/Jerusalem"),
    ("XSAU", "Saudi Exchange", "Riyadh", "SA", 46.72, 24.69, "Asia/Riyadh"), ("XDFM", "Dubai Financial Market", "Dubai", "AE", 55.27, 25.2, "Asia/Dubai"),
    ("XJSE", "Johannesburg Stock Exchange", "Johannesburg", "ZA", 28.04, -26.2, "Africa/Johannesburg"), ("XKAR", "Pakistan Stock Exchange", "Karachi", "PK", 67.01, 24.86, "Asia/Karachi"),
    ("AIXK", "Astana International Exchange", "Astana", "KZ", 71.45, 51.18, "Asia/Almaty"), ("XBOM", "BSE, NSE", "Mumbai", "IN", 72.88, 19.07, "Asia/Kolkata"),
    ("XBKK", "Stock Exchange of Thailand", "Bangkok", "TH", 100.5, 13.75, "Asia/Bangkok"), ("XKLS", "Bursa Malaysia", "Kuala Lumpur", "MY", 101.69, 3.14, "Asia/Kuala_Lumpur"),
    ("XSES", "Singapore Exchange", "Singapore", "SG", 103.85, 1.29, "Asia/Singapore"), ("XIDX", "Indonesia Stock Exchange", "Jakarta", "ID", 106.85, -6.21, "Asia/Jakarta"),
    ("XHKG", "Hong Kong Stock Exchange", "Hong Kong", "HK", 114.16, 22.28, "Asia/Hong_Kong"), ("XSHG", "Shenzhen Stock Exchange", "Shenzhen", "CN", 114.06, 22.55, "Asia/Shanghai"),
    ("XSHG", "Shanghai Stock Exchange", "Shanghai", "CN", 121.47, 31.23, "Asia/Shanghai"), ("XTAI", "Taiwan Stock Exchange", "Taipei", "TW", 121.53, 25.05, "Asia/Taipei"),
    ("XPHS", "Philippine Stock Exchange", "Manila", "PH", 120.98, 14.6, "Asia/Manila"), ("XKRX", "Korea Exchange", "Seoul", "KR", 126.98, 37.57, "Asia/Seoul"),
    ("XTKS", "Tokyo Stock Exchange", "Tokyo", "JP", 139.69, 35.69, "Asia/Tokyo"), ("XASX", "Australian Securities Exchange", "Sydney", "AU", 151.21, -33.87, "Australia/Sydney"),
    ("XNZE", "NZX", "Wellington", "NZ", 174.78, -41.29, "Pacific/Auckland"),
]


def bourses():
    import exchange_calendars as xc
    import pandas as pd
    today = date.today()
    start, rows, until = f"{today.year}-{today.month:02}-01", [], f"{today.year + 1}-12-31"
    for code, name, city, country, lon, lat, zone in EXCHANGES:
        # some countries publish the holidays of one year at a time
        for end in (until, f"{today.year}-12-31"):
            try:
                cal = xc.get_calendar(code, start=start, end=end)
                break
            except ValueError:
                cal = None
        if cal is None:
            raise ValueError(f"no calendar for {code}")
        local = lambda t: None if pd.isna(t) else t.tz_convert(cal.tz).strftime("%H:%M")
        hours = {d.strftime("%Y-%m-%d"): (local(r.open), local(r.close), local(r.break_start), local(r.break_end)) for d, r in cal.schedule.iterrows()}
        usual = Counter(hours.values()).most_common(1)[0][0]
        working = [d.strftime("%Y-%m-%d") for d in pd.date_range(start, end) if cal.weekmask[d.weekday()] == "1"]
        shut = [d for d in working if d not in hours]
        # where the next year is not published yet, at least its first day is known; India trades on it
        if end != until and country != "IN" and cal.weekmask[date(today.year + 1, 1, 1).weekday()] == "1":
            shut.append(f"{today.year + 1}-01-01")
        rows.append([lon, lat, name, city, country, zone, str(cal.tz), cal.weekmask, *usual[:2], [usual[2], usual[3]] if usual[2] else None,
                     shut, {d: list(h[:2]) for d, h in hours.items() if h[:2] != usual[:2]}, end])
    save("bourses", {"cols": ["lon", "lat", "name", "city", "country", "zone", "clock", "days", "open", "close", "pause", "shut", "short", "until"], "rows": rows})
    print(f"[worldshift] bourses: {len(rows)}")


if __name__ == "__main__":
    {"giants": giants, "bourses": bourses}[sys.argv[1]]()
