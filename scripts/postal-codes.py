"""Convert pochtovyindex.ru indexes.csv to ranges of addressable postcodes."""
import csv
import json
import sys
from collections import defaultdict
from pathlib import Path


def ranges(codes):
    first = last = codes[0]
    for code in codes[1:]:
        if code != last + 1:
            yield str(first) if first == last else f"{first}-{last}"
            first = code
        last = code
    yield str(first) if first == last else f"{first}-{last}"


regions = defaultdict(set)
with open(sys.argv[1], encoding="utf-8-sig", newline="") as source:
    for row in csv.DictReader(source):
        if row["addressable"] == "1":
            regions[row["region"]].add(int(row["index"]))

if len(regions) < 80 or 101000 not in regions["Москва"]:
    raise ValueError("Incomplete Russian postcode directory")
data = {region: " ".join(ranges(sorted(codes))) for region, codes in regions.items()}
output = Path(__file__).resolve().parents[1] / "apps/web/src/shared/postal-codes.json"
output.write_text(json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
