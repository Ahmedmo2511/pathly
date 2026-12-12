# Orders Pipeline — Data Dictionary & Policy / قاموس البيانات وسياسة المعالجة

## Business Question / سؤال العمل
How much paid revenue did each customer segment (`business` vs `retail`) generate, and can we rerun the daily CSV load without inflating totals?

ما إجمالي الإيرادات المدفوعة لكل شريحة عملاء (`business` مقابل `retail`)، وهل يمكن إعادة تشغيل التحميل اليومي دون تضخيم النتائج؟

## Input Files / ملفات الإدخال
1. `customers.csv` (5 rows):
   - `customer_id` (`TEXT`, Primary Key, required, e.g. `CUST-01`)
   - `customer_name` (`TEXT`, required)
   - `city` (`TEXT`, required)
   - `segment` (`TEXT`, required: `retail` or `business`)
2. `orders_raw.csv` (12 data rows):
   - `order_id` (`TEXT`, Business Key / Primary Key, required, e.g. `ORD-1001`)
   - `customer_id` (`TEXT`, Foreign Key -> `customers.customer_id`, required)
   - `order_date` (`TEXT`, strict ISO `YYYY-MM-DD`, required)
   - `amount_egp` (`TEXT` decimal -> stored as integer `amount_piastres`, finite `Decimal > 0` with at most 2 decimal places)
   - `status` (`TEXT`, allowed: `paid` or `refunded`)
   - `channel` (`TEXT`, allowed: `web` or `app`)

## Validation & Duplicate Policy / سياسة التحقّق والتكرار
- **Required fields:** Any row missing any of the 6 fields is rejected into `rejected_orders` with a reason (e.g. `ORD-1006` missing `customer_id`).
- **Date parsing:** `order_date` must parse strictly as `YYYY-MM-DD` via `date.fromisoformat` (rejects `ORD-1008` with `2026-13-40`).
- **Money representation:** Parse `amount_egp` with `decimal.Decimal` (never binary `float`), require `amount > 0` and exponent `>= -2`, and store `amount_piastres = int(amount * 100)` (rejects `ORD-1007` with `not_a_number` and `ORD-1009` with `-45.00`).
- **Referential integrity:** `customer_id` must exist in `customers`.
- **Business key & duplicates:** `order_id` is the business key (`PRIMARY KEY`). The first valid occurrence is kept (`INSERT OR IGNORE`); any duplicate `order_id` within the same file (such as the second `ORD-1001`) or across pipeline reruns is counted as skipped/duplicate without inflating totals.

## Expected Results (Run 1 and Run 2) / النتائج المتوقعة
- Source rows in `orders_raw.csv`: **12**
- Rejected rows: **4** (`ORD-1006`, `ORD-1007`, `ORD-1008`, `ORD-1009`)
- Run 1: **7** inserted, **1** in-file duplicate (`ORD-1001`)
- Run 2 (rerun on same DB): **0** inserted, **8** duplicates skipped (7 already stored + 1 in-file duplicate)
- Stored `orders` count (after Run 1 and Run 2): **7**
- Total accepted order value (`SUM(amount_piastres)` across `paid` + `refunded`): **194,100 piastres (`1941.00 EGP`)**
- Paid orders count: **6** | Paid revenue: **170,100 piastres (`1701.00 EGP`)**
- Paid revenue by segment (`JOIN orders + customers WHERE status = 'paid'`):
  - `business`: **3** orders, **126,100 piastres (`1261.00 EGP`)**
  - `retail`: **3** orders, **44,000 piastres (`440.00 EGP`)**

## Failure Case & Diagnosis / حالة عطل وطريقة التشخيص
If `orders_raw.csv` contains a typo like `ORD-1007` (`not_a_number`) or `ORD-1008` (`2026-13-40`), a naive `float(row["amount_egp"])` or unguarded `INSERT` crashes mid-batch. Checking `rejected_orders` (row number, `order_id`, and `reason`) isolates the exact bad records while allowing valid rows in the transaction to commit cleanly, and checking `PRAGMA foreign_keys = ON` catches missing `customer_id` references before reporting.
