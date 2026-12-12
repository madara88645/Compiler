"""Replay labeled authoring requests without a model, host or network connection."""

import argparse
from collections import Counter
import csv
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.authoring.plan import make_plan  # noqa: E402

DATA = ROOT / "docs/evaluations"
DEVELOPMENT = ("cases", "challenges")


def evaluate(datasets=DEVELOPMENT):
    checks = Counter()
    errors = []
    seen = set()
    for dataset in datasets:
        path = DATA / f"authoring-{dataset}.tsv"
        with path.open(encoding="utf-8") as stream:
            for line, row in enumerate(csv.DictReader(stream, delimiter="\t"), 2):
                task = row["task"].strip()
                if not task or task.casefold() in seen:
                    raise ValueError(f"Empty or duplicate task in {path.name}:{line}")
                seen.add(task.casefold())
                plan = make_plan("agent", task)
                checks["tasks"] += 1
                checks["language"] += plan.lang == row["language"]
                checks["profile"] += plan.practice.id == row["profile"]
                if (plan.lang, plan.practice.id) != (row["language"], row["profile"]):
                    errors.append(
                        f"{path.name}:{line} {plan.lang}/{plan.practice.id} "
                        f"expected {row['language']}/{row['profile']} · {task}"
                    )
    return dict(checks), errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--holdout", action="store_true", help="Report the separate evaluation set only."
    )
    args = parser.parse_args()
    counts, misses = evaluate(("holdout",) if args.holdout else DEVELOPMENT)
    print(counts)
    for miss in misses:
        print(miss)
    # The development corpus gates regressions. Holdout errors are reported,
    # never made a requirement for a perfect classification rate.
    sys.exit(bool(misses) and not args.holdout)
