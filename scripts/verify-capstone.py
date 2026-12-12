"""Verify Pathly's Data Engineering capstone dataset & reference pipeline."""

from __future__ import annotations

import importlib.util
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "public" / "curriculum" / "orders-pipeline"
SOLUTION_PATH = DATA_DIR / "solution" / "reference_pipeline.py"

spec = importlib.util.spec_from_file_location("reference_pipeline", SOLUTION_PATH)
assert spec and spec.loader
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def main() -> None:
    customers_csv = DATA_DIR / "customers.csv"
    orders_csv = DATA_DIR / "orders_raw.csv"
    assert customers_csv.is_file(), f"Missing {customers_csv}"
    assert orders_csv.is_file(), f"Missing {orders_csv}"

    with tempfile.TemporaryDirectory() as tmpdir:
        db_path = Path(tmpdir) / "capstone.db"

        run1 = module.run_pipeline(customers_csv, orders_csv, db_path)
        assert run1["source_rows"] == 12, run1
        assert run1["accepted_rows"] == 8, run1
        assert run1["rejected_rows"] == 4, run1
        assert run1["inserted_rows"] == 7, run1
        assert run1["duplicate_rows"] == 1, run1
        assert run1["stored_orders"] == 7, run1
        assert run1["total_accepted_piastres"] == 194100, run1
        assert run1["total_accepted_egp"] == "1941.00", run1
        assert run1["paid_orders"] == 6, run1
        assert run1["paid_revenue_piastres"] == 170100, run1
        assert run1["paid_revenue_egp"] == "1701.00", run1
        assert run1["paid_by_segment"] == {
            "business": {"orders": 3, "revenue_piastres": 126100, "revenue_egp": "1261.00"},
            "retail": {"orders": 3, "revenue_piastres": 44000, "revenue_egp": "440.00"},
        }, run1
        assert [(r["order_id"], r["reason"]) for r in run1["rejections"]] == [
            ("ORD-1006", "missing_customer_id"),
            ("ORD-1007", "invalid_amount"),
            ("ORD-1008", "invalid_order_date"),
            ("ORD-1009", "non_positive_amount"),
        ], run1

        # Run a second time against the same SQLite DB to verify idempotency.
        run2 = module.run_pipeline(customers_csv, orders_csv, db_path)
        assert run2["source_rows"] == 12, run2
        assert run2["rejected_rows"] == 4, run2
        assert run2["inserted_rows"] == 0, run2
        assert run2["duplicate_rows"] == 8, run2
        assert run2["stored_orders"] == 7, run2
        assert run2["total_accepted_piastres"] == 194100, run2
        assert run2["paid_revenue_piastres"] == 170100, run2
        assert run2["paid_by_segment"] == run1["paid_by_segment"], run2

    print("Capstone reference pipeline verified: 12 source rows -> 7 stored, 4 rejected, 1941.00 EGP total, 1701.00 EGP paid (idempotent on rerun).")


if __name__ == "__main__":
    main()
