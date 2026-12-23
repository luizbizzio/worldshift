"""The names of the cities of /maps/citygrowth in the languages of the site: labels of Wikidata (CC0).

    python -I scripts/python/build_citynames.py

Each city of data/processed/layers/citygrowth.json is found by its place and name in Natural Earth, which gives its Wikidata number,
or in Wikidata itself; what cannot be found keeps its English name. Writes data/processed/layers/citynames/<language>.json with the
names that differ from the English one. The answers of Wikidata stay in data/raw/citynames.
"""
import collections, concurrent.futures, json, math, pathlib, re, sys, time, unicodedata, urllib.parse, urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw"
OUT = ROOT / "data" / "processed" / "layers" / "citynames"
# the Wikidata languages of each language of the site, the best first
FIRST = {"Helsinki", "Aden", "Kyiv"}  # "Helsinki (Helsingfors)": the first of the two is the English one (src/js/moving/tale.js does the same)
WRONG = {"Asaba", "Huaiyin District", "Maoming"}  # their number in Natural Earth is that of another city
CODES = {"pt-BR": ["pt-br", "pt"], "zh-Hans": ["zh-hans", "zh-cn", "zh"], "sr": ["sr-ec", "sr"], "nb": ["nb", "no"]}
FOREIGN = {"ar", "bg", "bn", "el", "fa", "he", "hi", "ja", "ko", "ru", "sr", "th", "uk", "ur", "zh-Hans"}  # written in letters other than ours


def norm(s):
    return re.sub("[^a-z]", "", unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower())


def wanted(name):
    m = re.search(r"\((.+)\)$", name)
    parts = [re.sub(r" *\(.+\)$", "", name)] + ([m[1]] if m else [])
    parts += [re.sub(r" (City|District)$", "", p) for p in parts]
    return {norm(p) for p in parts} - {""}


def english(name):
    m = re.match(r"(.+?) *\((.+)\)$", name)
    return name if not m else m[1] if m[1] in FIRST else m[2]


def km(a, b, c, d):
    return math.hypot(((a - c + 540) % 360 - 180) * math.cos(math.radians(b)), b - d) * 111


def ask(query, file):
    """The rows of a query to Wikidata, asked for once."""
    path = RAW / "citynames" / file
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        for turn in range(4):
            try:
                req = urllib.request.Request("https://query.wikidata.org/sparql", urllib.parse.urlencode({"query": query}).encode(), {"Accept": "application/sparql-results+json", "User-Agent": "WorldShift data build (https://worldshift.org)"})
                path.write_bytes(urllib.request.urlopen(req, timeout=90).read())
                break
            except OSError as e:
                if turn == 3:
                    raise
                print("  again:", e)
                time.sleep(10 * (turn + 1))
    return json.loads(path.read_text(encoding="utf8"))["results"]["bindings"]


def main():
    sys.stdout.reconfigure(encoding="utf8")
    cities = [r[:4] for r in json.loads((ROOT / "data/processed/layers/citygrowth.json").read_text(encoding="utf8"))["rows"]]
    points = []
    for f in json.loads((RAW / "naturalearth" / "ne_10m_populated_places.geojson").read_text(encoding="utf8"))["features"]:
        p = {k.lower(): v for k, v in f["properties"].items()}
        if p.get("wikidataid"):
            points.append((p["longitude"], p["latitude"], {norm(p.get(k)) for k in ("name", "nameascii", "namealt", "name_en")}, p["wikidataid"]))
    item = {}
    for lon, lat, name, _ in cities:
        near = [(km(lon, lat, x, y), q) for x, y, n, q in points if abs(y - lat) < 0.6 and n & wanted(name)]
        if near and min(near)[0] < 60:
            item[name] = min(near)[1]
    # the others, by their English name in Wikidata, near the place
    rest = [c for c in cities if c[2] not in item]
    labels = lambda name: {re.sub(r" *\(.+\)$", "", name), re.sub(r" (City|District)$", "", name), *re.findall(r"\((.+)\)$", name)}
    groups = [rest[i:i + 60] for i in range(0, len(rest), 60)]
    def find(k):
        words = " ".join(json.dumps(x, ensure_ascii=False) + "@en" for c in groups[k] for x in sorted(labels(c[2])))
        return ask(f"SELECT ?name ?item ?at ?links WHERE {{ VALUES ?name {{ {words} }} ?item rdfs:label ?name ; wdt:P625 ?at ; wdt:P1082 ?people ; wikibase:sitelinks ?links . }}", f"find-{k}.json")
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        found = [r for rows in pool.map(find, range(len(groups))) for r in rows]
    for lon, lat, name, _ in rest:
        best = []
        for r in found:
            if r["name"]["value"] in labels(name):
                x, y = map(float, re.findall(r"-?[\d.]+(?:E-?\d+)?", r["at"]["value"])[:2])
                if km(lon, lat, x, y) < 50:
                    best.append((int(r["links"]["value"]), r["item"]["value"].rsplit("/", 1)[1]))
        if best:
            item[name] = max(best)[1]
    codes = sorted(p.stem for p in (ROOT / "src" / "locales").glob("*.json"))
    langs = sorted({c for code in codes for c in CODES.get(code, [code])} | {"en"})
    ids = sorted(set(item.values()))
    parts = [ids[i:i + 150] for i in range(0, len(ids), 150)]
    def names(k):
        return ask("SELECT ?item ?l WHERE { VALUES ?item { " + " ".join("wd:" + q for q in parts[k]) + " } ?item rdfs:label ?l . FILTER(LANG(?l) IN (" + ", ".join(json.dumps(x) for x in langs) + ")) }", f"names-{k}.json")
    label = collections.defaultdict(dict)
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        for rows in pool.map(names, range(len(parts))):
            for r in rows:
                label[r["item"]["value"].rsplit("/", 1)[1]][r["l"]["xml:lang"]] = r["l"]["value"]
    # an item of another name is the wrong one (a province, a district)
    odd = [(n, label[q].get("en")) for n, q in item.items() if not any(w in norm(label[q].get("en")) or norm(label[q].get("en")) in w for w in wanted(n) if w and label[q].get("en"))]
    print(f"[worldshift] {len(item)} of {len(cities)} cities found; {len(odd)} with another name:", odd[:80])
    OUT.mkdir(parents=True, exist_ok=True)
    # written by hand where the labels of Wikidata are not those in use (Brazilian Portuguese)
    own = json.loads((ROOT / "data" / "curated" / "citynames.json").read_text(encoding="utf8"))
    for code in codes:
        out = dict(own.get(code, {}))
        for name, q in ([] if code in own else item.items()):
            text = next((label[q][c] for c in CODES.get(code, [code]) if c in label[q]), None)
            if not text:
                continue
            text = re.sub(r"\s*[(（].*[)）]$", "", text).strip()
            # Wikidata names the prefecture of Tokyo; the city is called without its last sign
            text = {"東京都": "東京", "东京都": "东京", "도쿄도": "도쿄"}.get(text, text)
            if name in WRONG:
                continue
            if text != english(name) and text and not (code in FOREIGN and re.search("[A-Za-z]", text)) and (code in FOREIGN or not re.search("[^\x00-\u024f\u1e00-\u1eff\u2010-\u2019]", text)):
                out[english(name)] = text
        if len(out) < 60:
            raise ValueError(f"{code}: {len(out)} names")
        (OUT / f"{code}.json").write_text(json.dumps(dict(sorted(out.items())), ensure_ascii=False, separators=(",", ":")), encoding="utf8", newline="\n")
        print(f"  {code}: {len(out)}", end="")
    print()


main()
