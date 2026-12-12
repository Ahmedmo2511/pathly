"""Reference implementation for Pathly's Data Engineering capstone pipeline.

Uses only Python's standard library and SQLite. Deterministic money arithmetic
is preserved by converting EGP decimals to integer piastres (1 EGP = 100 piastres).
"""

from __future__ import annotations

import argparse
import contextlib
import csv
import json
import sqlite3
from datetime import date
from decimal import Decimal, InvalidOperation
from pathlib import Path

ALLOWED_STATUSES = {"paid", "refunded"}
ALLOWED_CHANNELS = {"web", "app"}
REQUIRED_FIELDS = (
    "order_id",
    "customer_id",
    "order_date",
    "amount_egp",
    "status",
    "channel",
)


def create_schema(conn: sqlite3.Connection) -> None:
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS customers (
            customer_id TEXT PRIMARY KEY,
            customer_name TEXT NOT NULL,
            city TEXT NOT NULL,
            segment TEXT NOT NULL CHECK (segment IN ('retail', 'business'))
        );

        CREATE TABLE IF NOT EXISTS orders (
            order_id TEXT PRIMARY KEY,
            customer_id TEXT NOT NULL REFERENCES customers(customer_id),
            order_date TEXT NOT NULL,
            amount_piastres INTEGER NOT NULL CHECK (amount_piastres > 0),
            status TEXT NOT NULL CHECK (status IN ('paid', 'refunded')),
            channel TEXT NOT NULL CHECK (channel IN ('web', 'app'))
        );

        CREATE TABLE IF NOT EXISTS rejected_orders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            run_number INTEGER NOT NULL,
            source_row INTEGER NOT NULL,
            order_id TEXT NOT NULL,
            reason TEXT NOT NULL
        );
        """
    )


def parse_piastres(raw: str) -> int:
    try:
        amount = Decimal(raw.strip())
    except InvalidOperation as exc:
        raise ValueError("invalid_amount") from exc
    if not amount.is_finite():
        raise ValueError("non_finite_amount")
    if amount <= 0:
        raise ValueError("non_positive_amount")
    exp = amount.as_tuple().exponent
    if not isinstance(exp, int) or exp < -2:
        raise ValueError("too_many_decimal_places")
    return int((amount * 100).to_integral_exact())


def validate_order(
    row: dict[str, str], known_customers: set[str]
) -> tuple[tuple[str, str, str, int, str, str] | None, str | None]:
    cleaned = {k: (row.get(k) or "").strip() for k in REQUIRED_FIELDS}
    for field in REQUIRED_FIELDS:
        if not cleaned[field]:
            return None, f"missing_{field}"
    if cleaned["customer_id"] not in known_customers:
        return None, "unknown_customer_id"
    try:
        date.fromisoformat(cleaned["order_date"])
    except ValueError:
        return None, "invalid_order_date"
    try:
        piastres = parse_piastres(cleaned["amount_egp"])
    except ValueError as err:
        return None, str(err)
    if cleaned["status"] not in ALLOWED_STATUSES:
        return None, "invalid_status"
    if cleaned["channel"] not in ALLOWED_CHANNELS:
        return None, "invalid_channel"
    return (
        cleaned["order_id"],
        cleaned["customer_id"],
        cleaned["order_date"],
        piastres,
        cleaned["status"],
        cleaned["channel"],
    ), None


def run_pipeline(customers_csv: Path, orders_csv: Path, db_path: Path) -> dict:
    with contextlib.closing(sqlite3.connect(db_path)) as conn, conn:
        create_schema(conn)
        run_number = (
            conn.execute(
                "SELECT COALESCE(MAX(run_number), 0) + 1 FROM rejected_orders"
            ).fetchone()[0]
        )

        with customers_csv.open("r", encoding="utf-8", newline="") as handle:
            for row in csv.DictReader(handle):
                conn.execute(
                    """
                    INSERT OR IGNORE INTO customers(customer_id, customer_name, city, segment)
                    VALUES (?, ?, ?, ?)
                    """,
                    (
                        row["customer_id"].strip(),
                        row["customer_name"].strip(),
                        row["city"].strip(),
                        row["segment"].strip(),
                    ),
                )

        known_customers = {
            r[0] for r in conn.execute("SELECT customer_id FROM customers").fetchall()
        }

        source_rows = 0
        accepted_rows = 0
        inserted_rows = 0
        duplicate_rows = 0
        rejections: list[dict] = []

        with orders_csv.open("r", encoding="utf-8", newline="") as handle:
            for idx, row in enumerate(csv.DictReader(handle), start=1):
                source_rows += 1
                record, reason = validate_order(row, known_customers)
                if reason is not None or record is None:
                    order_id = (row.get("order_id") or "").strip()
                    conn.execute(
                        """
                        INSERT INTO rejected_orders(run_number, source_row, order_id, reason)
                        VALUES (?, ?, ?, ?)
                        """,
                        (run_number, idx, order_id, reason or "invalid_row"),
                    )
                    rejections.append(
                        {"source_row": idx, "order_id": order_id, "reason": reason}
                    )
                    continue

                accepted_rows += 1
                cursor = conn.execute(
                    """
                    INSERT OR IGNORE INTO orders(
                        order_id, customer_id, order_date, amount_piastres, status, channel
                    ) VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    record,
                )
                if cursor.rowcount == 1:
                    inserted_rows += 1
                else:
                    duplicate_rows += 1

        stored_orders, total_accepted_piastres = conn.execute(
            "SELECT COUNT(*), COALESCE(SUM(amount_piastres), 0) FROM orders"
        ).fetchone()
        paid_orders, paid_revenue_piastres = conn.execute(
            "SELECT COUNT(*), COALESCE(SUM(amount_piastres), 0) FROM orders WHERE status = 'paid'"
        ).fetchone()
        segment_rows = conn.execute(
            """
            SELECT c.segment, COUNT(o.order_id) AS order_count,
                   COALESCE(SUM(o.amount_piastres), 0) AS revenue_piastres
            FROM orders o
            JOIN customers c ON c.customer_id = o.customer_id
            WHERE o.status = 'paid'
            GROUP BY c.segment
            ORDER BY c.segment
            """
        ).fetchall()

    return {
        "run_number": run_number,
        "source_rows": source_rows,
        "accepted_rows": accepted_rows,
        "rejected_rows": len(rejections),
        "rejections": rejections,
        "inserted_rows": inserted_rows,
        "duplicate_rows": duplicate_rows,
        "stored_orders": stored_orders,
        "total_accepted_piastres": total_accepted_piastres,
        "total_accepted_egp": f"{total_accepted_piastres / 100:.2f}",
        "paid_orders": paid_orders,
        "paid_revenue_piastres": paid_revenue_piastres,
        "paid_revenue_egp": f"{paid_revenue_piastres / 100:.2f}",
        "paid_by_segment": {
            seg: {"orders": cnt, "revenue_piastres": rev, "revenue_egp": f"{rev / 100:.2f}"}
            for seg, cnt, rev in segment_rows
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Pathly Orders Pipeline (Reference)")
    parser.add_argument("--customers", type=Path, default=Path("customers.csv"))
    parser.add_argument("--orders", type=Path, default=Path("orders_raw.csv"))
    parser.add_argument("--db", type=Path, default=Path("orders.db"))
    args = parser.parse_args()
    summary = run_pipeline(args.customers, args.orders, args.db)
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
