import csv
import gzip
import json
import sys
from collections import Counter
from pathlib import Path

path = Path(sys.argv[1])
opener = gzip.open if path.suffix == ".gz" else open
counts = Counter()
with opener(path, "rt", encoding="utf-8-sig", newline="") as stream:
    for row in csv.DictReader(stream):
        counts[(row.get("card_type") or "").strip() or "unspecified"] += 1
print(json.dumps({"path": str(path), "rows": counts.total(), "card_types": counts}))
