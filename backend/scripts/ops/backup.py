"""Custom dump with control totals from the same snapshot. Uses libpq PG* settings."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import subprocess

import psycopg


def totals(db):
    return db.execute("""
        SELECT (SELECT count(*) FROM orders), (SELECT count(*) FROM order_items),
               (SELECT count(*) FROM inventory_levels), (SELECT count(*) FROM stock_movements),
               (SELECT coalesce(sum(total_amount), 0)::text FROM orders)
    """).fetchone()


def backup(folder):
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    name = os.environ["PGDATABASE"]
    if not re.fullmatch(r"[a-zA-Z0-9_]+", name):
        raise ValueError("Use a simple database name")
    prefix = name + "-"
    target = folder / (prefix + stamp + ".dump")
    temp = target.with_suffix(".partial")
    with psycopg.connect("") as db:
        db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        snapshot = db.execute("SELECT pg_export_snapshot()").fetchone()[0]
        expected = totals(db)
        subprocess.run(["pg_dump", "-Fc", "--snapshot", snapshot, "-f", temp], check=True)
    subprocess.run(["pg_restore", "-l", temp], stdout=subprocess.DEVNULL, check=True)
    target.with_suffix(".json").write_text(json.dumps(expected))
    temp.rename(target)
    # Only rotate complete pairs generated for this database in its dedicated directory.
    pattern = re.compile(prefix + r"\d{8}T\d{12}Z\.dump")
    pairs = sorted(p for p in folder.glob("*.dump") if pattern.fullmatch(p.name)
                   and p.with_suffix(".json").is_file())
    for old in pairs[:-14]:
        old.unlink()
        old.with_suffix(".json").unlink()
    print(target)


def verify(dump):
    if not dump.is_file():
        raise FileNotFoundError(dump)
    expected = json.loads(dump.with_suffix(".json").read_text())
    with psycopg.connect("") as db:
        if list(totals(db)) != expected:
            raise RuntimeError("Control totals differ")
    print("Control totals match")


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["backup", "verify"])
    parser.add_argument("path", type=Path)
    args = parser.parse_args()
    (backup if args.action == "backup" else verify)(args.path)
