"""Run with python -m scripts.check_reports on a disposable seeded benchmark."""
from datetime import datetime, timedelta, timezone
from pathlib import Path

import jwt
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.main import app


def check(db):
    def sql(statement):
        return db.execute(text(statement))

    if not sql("select current_database()").scalar_one().endswith("_benchmark"):
        raise RuntimeError("Expected disposable *_benchmark")
    sql("SET LOCAL TIME ZONE 'UTC'")
    sql("UPDATE users SET is_active=true WHERE user_id IN (1,2,3)")
    sql("""INSERT INTO user_roles(user_id,role_id)
           SELECT CASE role_name WHEN 'ADMIN' THEN 1 WHEN 'BRANCH_MANAGER' THEN 2 ELSE 3 END,
                  role_id FROM roles WHERE role_name IN ('ADMIN','BRANCH_MANAGER','CUSTOMER')""")
    sql("INSERT INTO user_branch_access(user_id,branch_id) VALUES(2,1)")
    client = TestClient(app)
    prefix = "/api/v1/reports/"
    day = dict(date_from="2026-01-01", date_to="2026-01-01")
    paths = client.get("/openapi.json").json()["paths"]

    def get(path, user=2, status=200, **params):
        assert prefix + path in paths
        token = jwt.encode({"sub": str(user), "exp": datetime.now(timezone.utc) + timedelta(minutes=5)},
                           settings.SECRET_KEY, algorithm="HS256")
        response = client.get(prefix + path, params=params,
                              headers={"Authorization": "Bearer " + token} if user else {})
        assert response.status_code == status, (path, response.status_code, response.text[:300])
        return response.json()

    audit = Path(__file__).resolve().parents[2] / "docs/database/uc25/reconcile.sql"

    def compare_daily(period, user=2):
        params = dict(period, branch_id=1)
        expected = db.execute(text(audit.read_text(encoding="utf-8")), params).mappings().all()
        revenue = get("revenue", user=user, **params)
        orders = get("orders", user=user, **params)
        assert [(r["branch_id"], r["report_date"], r["net_revenue"], r["refunds_paid"])
                for r in revenue] == [
            (r.branch_id, r.report_date.isoformat(), str(r.net_revenue), str(r.refunds_paid))
            for r in expected
        ]
        assert [(r["branch_id"], r["report_date"], r["total_orders"], r["average_order_value"])
                for r in orders] == [
            (r.branch_id, r.report_date.isoformat(), r.total_orders, str(r.average_order_value))
            for r in expected if r.total_orders
        ]

    def compare_products(user=2):
        query = text(audit.with_name("products.sql").read_text(encoding="utf-8"))
        for ranking in ("best", "slow"):
            params = dict(day, branch_id=1, ranking=ranking, limit=10)
            expected = db.execute(query, params).all()
            actual = get("products", user=user, **params)
            assert [(r["product_id"], r["units_sold"]) for r in actual] == expected

    for path in ("orders", "revenue", "products", "inventory"):
        params = {} if path == "inventory" else day
        get(path, user=None, status=401, **params)
        get(path, user=3, status=403, **params)
        get(path, branch_id=2, status=403, **params)
        get(path, branch_id=-1, status=422, **params)
        assert get(path, user=1, branch_id=2, **params)
    get("orders", date_from="2026-01-02", date_to="2026-01-01", status=422)
    get("inventory", status=422, **day)
    assert get("orders", date_from="2000-01-01", date_to="2000-01-01") == []
    assert len(get("orders", user=1, **day)) == 10
    for path, params in (("revenue", day), ("orders", day), ("products", dict(day, limit=1)),
                         ("inventory", dict(variant_id=1))):
        result = get(path, branch_id=1, **params)
        assert result == get(path, **params)
        print(path, result)
        assert len(result) == 1 and result[0]["branch_id"] == 1
    assert get("products", ranking="slow", limit=1, **day)[0]["units_sold"] == 0
    level = get("inventory", variant_id=1)[0]
    assert level["available_qty"] == 10
    assert (level["on_hand_qty"], level["reserved_qty"], level["available_qty"]) == sql(
        "SELECT on_hand_qty,reserved_qty,on_hand_qty-reserved_qty FROM inventory_levels "
        "WHERE branch_id=1 AND variant_id=1"
    ).one()
    assert get("revenue", **day)[0]["net_revenue"] == "1570.00"
    compare_daily(day)
    compare_products()
    compare_daily(dict(date_from="2000-01-01", date_to="2000-01-01"))
    sql("""UPDATE orders SET shipping_fee=15,discount_amount=10,total_amount=315 WHERE order_id=10""")
    sql("""INSERT INTO payments(order_id,payment_method,amount,status)
           VALUES(10,'COD',315,'SUCCESS'),(10,'COD',315,'FAILED')""")
    sql("""INSERT INTO refunds(order_id,amount,refund_method,status)
           SELECT id,amount,'BANK_TRANSFER',state FROM (VALUES
           (10,20,'COMPLETED'),(10,30,'COMPLETED'),(10,40,'FAILED'),(10,10,'PENDING'),
           (20,310,'COMPLETED')) AS r(id,amount,state)""")
    sql("UPDATE orders SET order_status='CANCELLED' WHERE order_id=30")
    sql("UPDATE orders SET payment_status='REFUNDED' WHERE order_id=37")
    sql("UPDATE refunds SET refunded_at='2026-11-30 17:00+00' WHERE order_id IN (10,20)")
    sql("""INSERT INTO refunds(order_id,amount,refund_method,status,refunded_at)
           VALUES(30,310,'BANK_TRANSFER','COMPLETED','2026-11-30 17:00+00')""")
    compare_daily(day)
    compare_products()
    compare_daily(dict(date_from="2026-12-01", date_to="2026-12-01"))
    payout = get("revenue", date_from="2026-12-01", date_to="2026-12-01")[0]
    assert payout["refunds_paid"] == "670.00" and payout["net_revenue"] == "0.00"
    assert get("revenue", **day)[0]["net_revenue"] == "570.00"
    result = get("orders", **day)[0]
    assert result["total_orders"] == 2 and result["average_order_value"] == "285.00"
    assert sum(row["units_sold"] for row in get("products", **day)) == 6
    sql("UPDATE orders SET created_at='2026-01-01 17:00+00' WHERE order_id=47")
    assert get("revenue", **day)[0]["net_revenue"] == "250.00"
    compare_daily(dict(date_from="2026-01-01", date_to="2026-01-02"))
    # Received quantities are independent of the refund cash-flow. One
    # completed return line now removes one sold unit in both SQL and API.
    sql("""INSERT INTO returns(return_number,order_id,customer_user_id,return_branch_id,reason,status)
           SELECT 'UC25-CHECK-RET',order_id,customer_user_id,branch_id,'Test','COMPLETED'
           FROM orders WHERE order_id=10""")
    sql("""INSERT INTO return_items(return_id,order_item_id,variant_id,requested_qty,received_qty,
                                    restock_qty,refund_amount)
           SELECT r.return_id,i.order_item_id,i.variant_id,1,1,0,20
           FROM returns r JOIN order_items i USING(order_id)
           WHERE r.return_number='UC25-CHECK-RET' ORDER BY i.order_item_id LIMIT 1""")
    compare_products()
    assert sum(row["units_sold"] for row in get("products", **day)) == 2

    # Closing a branch must not change historical totals for ADMIN, while
    # current-stock reporting and the manager's operational scope stay closed.
    prior = {path: get(path, user=1, **day) for path in ("revenue", "orders", "products")}
    sql("UPDATE branches SET is_active=false WHERE branch_id=1")
    for path, expected in prior.items():
        assert get(path, user=1, **day) == expected
        assert get(path, user=1, branch_id=1, **day) == [r for r in expected if r["branch_id"] == 1]
        get(path, status=403, **day)
    compare_daily(day, user=1)
    compare_products(user=1)
    get("inventory", user=1, branch_id=1, status=403)
    sql("UPDATE branches SET is_active=true WHERE branch_id=1")
    for invalid in (
        "UPDATE orders SET total_amount=0 WHERE order_id=10",
        "UPDATE order_items SET quantity=-1 WHERE order_id=10",
        "UPDATE refunds SET amount=-1 WHERE order_id=10",
        "UPDATE payments SET amount=0 WHERE order_id=10",
        "UPDATE inventory_levels SET reserved_qty=-1 WHERE branch_id=1 AND variant_id=1",
        "UPDATE product_variants SET price=-1 WHERE variant_id=1",
    ):
        try:
            with db.begin_nested():
                sql(invalid)
        except IntegrityError as exc:
            assert exc.orig.sqlstate == "23514"
            print(exc.orig.diag.constraint_name)
        else:
            raise AssertionError(invalid)


if __name__ == "__main__":
    with Session(create_engine(settings.DATABASE_URL)) as session:
        app.dependency_overrides[get_db] = lambda: session
        try:
            check(session)
        finally:
            app.dependency_overrides.pop(get_db)
            session.rollback()
