from collections import Counter
from scripts.import_open_prices_catalog import load_catalog, description


def test_real_open_prices_catalog_snapshot():
    meta, rows = load_catalog()
    assert len(rows) == meta["count"] == 2000
    assert meta["images"] == 6000
    assert Counter(r["category"] for r in rows) == meta["category_counts"]
    assert len({r["price_id"] for r in rows}) == 2000
    assert len({r["code"] for r in rows}) == 2000
    assert all("Open Food Facts contributors" in description(r) and "ODbL" in description(r) for r in rows)
