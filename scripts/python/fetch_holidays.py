"""Exports nationwide public holidays for the reference year using python-holidays (MIT).

Usage: python scripts/python/fetch_holidays.py <output.json>
Requires: pip install -r scripts/python/requirements.txt

Only holidays that the library classifies as PUBLIC and that apply country-wide
(no subdivision) are exported. Observed/substitute days are kept as separate entries
only when the library lists them, and are flagged.
"""
import json
import sys

import holidays
from holidays.constants import PUBLIC

YEARS = [2026]


def main(out_path):
    supported = holidays.list_supported_countries()
    result = {
        "library": "python-holidays",
        "version": holidays.__version__,
        "years": YEARS,
        "countries": {},
        "weekends": {},  # days off of the standard week, 0 is Sunday
    }
    for code in sorted(supported):
        if len(code) != 2:
            continue
        try:
            cls = holidays.country_holidays(code, years=YEARS, categories=(PUBLIC,), language="en_US")
        except Exception:
            try:
                cls = holidays.country_holidays(code, years=YEARS, categories=(PUBLIC,))
            except Exception as exc:  # pragma: no cover - library edge cases
                print(f"skip {code}: {exc}", file=sys.stderr)
                continue
        items = []
        for day, name in sorted(cls.items()):
            for part in str(name).split("; "):
                items.append({
                    "date": day.isoformat(),
                    "name": part,
                    "observed": "observed" in part.lower() or "substitute" in part.lower(),
                })
        result["countries"][code] = items
        result["weekends"][code] = sorted((day + 1) % 7 for day in cls.weekend)
    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(result, fh, ensure_ascii=False, indent=1, sort_keys=True)
    print(f"holidays: {len(result['countries'])} countries, version {holidays.__version__}")


if __name__ == "__main__":
    main(sys.argv[1])
