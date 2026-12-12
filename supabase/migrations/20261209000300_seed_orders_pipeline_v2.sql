-- Phase 3: Seed Release 2 of the Data Engineering track (14 skills across 5 modules around the Orders CSV -> SQLite pipeline).
-- Safe for both clean databases (called by seed.sql) and upgrading existing databases with Release 1 and learner progress.

create function public.seed_data_engineering_v2() returns void
language plpgsql set search_path = '' as $$
declare
  v_track_id uuid;
  v1_id uuid;
  v2_id uuid;
  v_mod_id uuid;
  v_skill_id uuid;
  v_node_id uuid;
  v_res_id uuid;
  v_nodes jsonb := '{}'::jsonb;
  v_mods jsonb := '{}'::jsonb;
  m record;
  s record;
  r record;
  e record;
begin
  select id into v_track_id from public.tracks where slug = 'data-engineering' for update;
  if not found then
    return;
  end if;

  if exists (select 1 from public.roadmap_releases where track_id = v_track_id and version = 2) then
    return;
  end if;

  update public.tracks
  set
    title = 'هندسة البيانات',
    description = 'ابنِ أول خط أنابيب بيانات عملي باستخدام Python وSQLite: من فحص ملف الطلبات CSV وتنظيفه إلى تحميله بشكل متكرر وتوليد تقارير SQL موثوقة.',
    title_en = 'Data Engineering',
    description_en = 'Build your first repeatable Python and SQLite orders pipeline: inspect raw CSV files, validate records, load idempotently, and verify SQL reports.'
  where id = v_track_id;

  select id into v1_id from public.roadmap_releases where track_id = v_track_id and version = 1;

  insert into public.roadmap_releases(
    track_id, version, state, revision, source_release_id, summary_en, summary_ar
  )
  values (
    v_track_id,
    2,
    'draft',
    1,
    v1_id,
    'Expanded 5-module hands-on Data Engineering path centered on the Orders CSV to SQLite pipeline.',
    'توسيع مسار هندسة البيانات إلى 5 وحدات عملية حول مشروع معالجة ملف الطلبات CSV وتحميله إلى SQLite.'
  )
  returning id into v2_id;

  for m in select * from (values
    (1, 'problem-and-files',
      'Project Brief & Raw CSV',
      'فهم المشكلة وملفات CSV',
      'Understand the business question, data dictionary, and raw input CSV files.',
      'تعرّف على سؤال العمل، قاموس البيانات، وبنية ملفات الإدخال الأولية.'),
    (2, 'validation-and-keys',
      'Cleaning, Validation & Keys',
      'التنظيف والتحقّق والمفاتيح',
      'Parse dates and money deterministically, reject malformed rows, and enforce a duplicate policy.',
      'تحليل التواريخ والمبالغ بدقة، عزل الصفوف المعيبة، وتطبيق سياسة منع التكرار.'),
    (3, 'relational-modeling-and-load',
      'Relational Schema & Safe Loading',
      'تصميم القاعدة والتحميل الآمن',
      'Model customers and orders with constraints and insert safely with bound parameters.',
      'تصميم جداول العملاء والطلبات مع القيود وإدخال الصفوف بأمان عبر المعاملات المرتبطة.'),
    (4, 'sql-query-and-idempotency',
      'SQL Analysis & Repeatable Loads',
      'الاستعلامات والتحميل المتكرر',
      'Aggregate segment revenue with JOINs and make rerunning the pipeline safe and idempotent.',
      'حساب الإيرادات لكل شريحة عبر JOIN وجعل إعادة تشغيل المسار آمنة دون تضخيم النتائج.'),
    (5, 'quality-and-capstone',
      'Quality Checks, Debugging & Capstone',
      'فحص الجودة والمشروع النهائي',
      'Verify row counts, diagnose failures, deliver the final report, and see next directions.',
      'التحقق من الأعداد، تشخيص الأعطال، تسليم التقرير النهائي، واستعراض الخطوات التالية.')
  ) as mods(sort_order, slug, title_en, title_ar, summary_en, summary_ar) loop
    insert into public.release_modules(
      release_id, slug, title_en, title_ar, summary_en, summary_ar, sort_order
    )
    values (v2_id, m.slug, m.title_en, m.title_ar, m.summary_en, m.summary_ar, m.sort_order)
    returning id into v_mod_id;
    v_mods := v_mods || jsonb_build_object(m.slug, v_mod_id::text);
  end loop;

  for s in select * from (values
    (1, 'problem-and-files', 'business-question-and-dataset', true, false, true, 0, 100,
      'Understand the dataset & business question',
      'فهم مجموعة البيانات وسؤال العمل',
      'Review the orders and customers CSV files, column rules, and the paid-revenue-by-segment goal before writing code.',
      'تعرّف على ملفي الطلبات والعملاء وقواعد الأعمدة وهدف حساب الإيرادات المدفوعة لكل شريحة قبل كتابة الكود.',
      'Identify all required columns, allowed statuses, and the exact business question your pipeline must answer.',
      'تحديد جميع الأعمدة المطلوبة، الحالات المسموح بها، وسؤال العمل الذي يجب أن يجيب عنه خط الأنابيب.',
      'Download customers.csv, orders_raw.csv, and data_dictionary.md. List the 6 columns of orders_raw.csv and note which rows look suspicious.',
      'نزّل ملفات customers.csv وorders_raw.csv وdata_dictionary.md، ثم دوّن الأعمدة الستة في ملف الطلبات وحدّد الصفوف المشبوهة يدوياً.',
      'Confirm orders_raw.csv has 12 data rows and 4 visibly problematic rows (ORD-1006, ORD-1007, ORD-1008, ORD-1009) plus 1 duplicate ORD-1001.',
      'تأكّد أن ملف orders_raw.csv يحتوي على 12 صف بيانات، منها 4 صفوف معيبة (ORD-1006 إلى ORD-1009) وصف مكرر هو ORD-1001.'),
    (2, 'problem-and-files', 'python-csv-inspection', true, false, true, 240, 100,
      'Set up Python & inspect CSV rows',
      'إعداد مشروع Python وفحص ملف CSV',
      'Use Python''s pathlib and csv.DictReader with UTF-8 encoding to count source rows and inspect raw values reliably.',
      'استخدم مكتبتي pathlib وcsv.DictReader بترميز UTF-8 لعدّ صفوف المصدر وفحص القيم الخام بدقة.',
      'Write a repeatable script that reads both CSV files without hardcoding machine-specific paths.',
      'كتابة سكربت قابل للتكرار يقرأ ملفي CSV دون مسارات ثابتة خاصة بجهاز واحد.',
      'Download starter_pipeline.py, write a short inspection snippet with csv.DictReader, and print the total row count of orders_raw.csv and customers.csv.',
      'نزّل starter_pipeline.py واكتب مقطع فحص باستخدام csv.DictReader لطباعة عدد الصفوف في كل من customers.csv وorders_raw.csv.',
      'Your inspection script should report 5 rows in customers.csv and 12 data rows in orders_raw.csv.',
      'يجب أن يطبع سكربت الفحص 5 صفوف في customers.csv و12 صف بيانات في orders_raw.csv.'),
    (3, 'validation-and-keys', 'parse-dates-and-money', true, false, false, 480, 100,
      'Parse dates & deterministic money',
      'تحليل التواريخ والمبالغ بدقة حتمية',
      'Validate ISO YYYY-MM-DD dates with date.fromisoformat and convert EGP decimals into exact integer piastres using Decimal.',
      'تحقّق من صيغة التاريخ YYYY-MM-DD عبر date.fromisoformat وحوّل المبالغ إلى قروش صحيحة باستخدام Decimal بدلاً من float.',
      'Prevent floating-point rounding drift and invalid calendar dates before data ever reaches SQLite.',
      'منع أخطاء التقريب العشري والتواريخ غير الصالحة قبل وصول البيانات إلى SQLite.',
      'Implement parse_piastres(raw_amount) in starter_pipeline.py using decimal.Decimal (> 0, max 2 decimals) and validate order_date with date.fromisoformat.',
      'نفّذ دالة parse_piastres في starter_pipeline.py باستخدام Decimal (أكبر من صفر وبخانتين عشريتين كحد أقصى) وتحقق من order_date عبر date.fromisoformat.',
      '150.50 becomes 15050 piastres; 89.99 becomes 8999; 2026-13-40, not_a_number, and -45.00 all raise ValueError.',
      'تتحوّل 150.50 إلى 15050 قرشاً و89.99 إلى 8999، بينما ترفض الدالة كلاً من 2026-13-40 وnot_a_number و-45.00.'),
    (4, 'validation-and-keys', 'handle-malformed-rows', true, false, false, 720, 100,
      'Reject missing & malformed rows cleanly',
      'عزل الصفوف الناقصة والمعيبة بأمان',
      'Catch parsing errors per row, verify required fields and valid statuses, and record rejected rows with clear reasons instead of crashing.',
      'التقط أخطاء كل صف على حدة، تحقّق من الحقول المطلوبة والحالات المسموحة، وسجّل الصفوف المرفوضة مع السبب بدلاً من توقف السكربت.',
      'Separate valid records from bad input rows with an auditable rejection reason for each failure.',
      'فصل السجلات الصالحة عن الصفوف المعيبة مع تسجيل سبب واضح لكل صف مرفوض.',
      'Implement row validation so missing fields, invalid dates, non-positive/bad amounts, and unknown customers are routed to rejected_orders.',
      'نفّذ دالة التحقّق بحيث تُحوَّل الحقول الفارغة والتواريخ أو المبالغ غير الصالحة والعملاء غير المعروفين إلى جدول rejected_orders.',
      'Exactly 4 rows are rejected: ORD-1006 (missing_customer_id), ORD-1007 (invalid_amount), ORD-1008 (invalid_order_date), ORD-1009 (non_positive_amount).',
      'يُرفض 4 صفوف بالضبط: ORD-1006 (نقص customer_id)، ORD-1007 (مبلغ غير صالح)، ORD-1008 (تاريخ غير صالح)، ORD-1009 (مبلغ غير موجب).'),
    (5, 'validation-and-keys', 'business-key-and-duplicates', true, false, false, 960, 100,
      'Business keys & duplicate policy',
      'اختيار مفتاح الأعمال وسياسة التكرار',
      'Define order_id as the stable business key and enforce a deterministic first-seen duplicate policy across raw files.',
      'حدّد order_id كمفتاح أعمال ثابت وطبّق سياسة واضحة للاحتفاظ بأول سجل صالح وتخطي التكرارات.',
      'Explain why business keys matter and predict how duplicate rows behave before loading.',
      'شرح أهمية مفاتيح الأعمال وتوقع سلوك الصفوف المكررة قبل التحميل.',
      'Inspect the two ORD-1001 rows in orders_raw.csv and document why order_id is a stronger primary key than CSV row number.',
      'افحص صفي ORD-1001 في orders_raw.csv ووثّق لماذا يُعد order_id مفتاحاً أساسياً أفضل من رقم الصف في الملف.',
      'Out of the 8 valid rows in orders_raw.csv, 1 is an in-file duplicate (ORD-1001), leaving 7 unique accepted orders.',
      'من بين 8 صفوف صالحة في orders_raw.csv، يوجد صف مكرر واحد (ORD-1001)، فيتبقى 7 طلبات فريدة مقبولة.'),
    (6, 'relational-modeling-and-load', 'relational-tables', true, false, false, 1200, 100,
      'Understanding relational tables & keys',
      'فهم الجداول',
      'Design normalized customers, orders, and rejected_orders tables with PRIMARY KEY, NOT NULL, CHECK, and FOREIGN KEY constraints.',
      'تعرّف على قاعدة البيانات والجدول والسجل والحقل، وصمّم جداول customers وorders وrejected_orders مع القيود والمفاتيح.',
      'Map entities into relational tables with explicit types, keys, and domain checks.',
      'تحويل كيانات المشروع إلى جداول علائقية بأنواع بيانات ومفاتيح وقيود واضحة.',
      'Design the customers and orders table columns on paper or SQL, specifying PRIMARY KEY, FOREIGN KEY, INTEGER amount_piastres, and CHECK constraints.',
      'صمّم جدولي العملاء والطلبات محدداً نوع كل حقل، المفتاح الأساسي، المفتاح الأجنبي، وقيد الموجبية على amount_piastres.',
      'Confirm orders.customer_id references customers(customer_id) and amount_piastres uses INTEGER > 0 rather than REAL/FLOAT.',
      'تأكّد أن orders.customer_id يشير إلى customers(customer_id) وأن amount_piastres من نوع INTEGER > 0 وليس FLOAT.'),
    (7, 'relational-modeling-and-load', 'sqlite-connection-and-ddl', true, false, false, 1440, 100,
      'Create the SQLite schema & foreign keys',
      'إنشاء قاعدة SQLite وتفعيل القيود',
      'Open SQLite safely in Python, enable PRAGMA foreign_keys = ON, and run idempotent CREATE TABLE IF NOT EXISTS statements.',
      'افتح اتصال SQLite من Python، فعّل PRAGMA foreign_keys = ON، وأنشئ الجداول باستخدام CREATE TABLE IF NOT EXISTS.',
      'Provision a reproducible local SQLite schema with foreign keys actively enforced.',
      'تهيئة قاعدة SQLite محلية قابلة للتكرار مع تفعيل قيود المفاتيح الأجنبية فعلياً.',
      'Implement create_schema(conn) in starter_pipeline.py and verify sqlite_master lists customers, orders, and rejected_orders.',
      'نفّذ دالة create_schema في starter_pipeline.py وتحقّق من وجود الجداول الثلاثة في sqlite_master.',
      'Running PRAGMA foreign_key_list(orders) confirms the foreign key to customers is registered and enforced.',
      'تنفيذ PRAGMA foreign_key_list(orders) يؤكد تسجيل قيد المفتاح الأجنبي إلى جدول customers وتفعيله.'),
    (8, 'relational-modeling-and-load', 'sql-insert', true, false, false, 1680, 100,
      'Insert validated rows in a transaction',
      'إدخال السجلات',
      'Insert customers and validated orders into SQLite using bound ? parameters inside a single atomic transaction.',
      'أضف صفوفاً إلى جدول SQLite باستخدام Python ومعاملات ? المرتبطة داخل معاملة ذرية واحدة.',
      'Load clean records safely without string interpolation or partial uncommitted writes.',
      'تحميل السجلات النظيفة بأمان دون دمج نصوص SQL أو ترك كتابات جزئية غير مكتملة.',
      'Load all 5 customers and the accepted orders into SQLite using bound ? parameters inside with conn: and commit cleanly.',
      'أدخل العملاء الخمسة والطلبات المقبولة في SQLite باستخدام معاملات ? المرتبطة داخل معاملة واحدة.',
      'After the first run, SELECT COUNT(*) FROM customers = 5 and SELECT COUNT(*) FROM orders = 7.',
      'بعد التشغيل الأول: عدد صفوف customers يساوي 5 وعدد صفوف orders يساوي 7.'),
    (9, 'sql-query-and-idempotency', 'sql-select', true, false, false, 1920, 0,
      'Query & filter loaded records',
      'استرجاع البيانات',
      'Query stored orders using SELECT, WHERE, and ORDER BY to verify specific rows and inspect paid vs refunded orders.',
      'اكتب استعلامات SELECT مع WHERE وORDER BY لاسترجاع السجلات المخزنة وفحص الطلبات المدفوعة والمستردة.',
      'Write parameterized SELECT queries to inspect stored orders and verify amounts.',
      'كتابة استعلامات SELECT مرتبطة لفحص الطلبات المخزنة والتحقق من قيمها.',
      'Write SQL queries to list all 7 stored orders by date, then select only paid orders and inspect ORD-1004 (refunded).',
      'اكتب استعلامات SQL لعرض الطلبات السبعة مرتبة بالتاريخ، ثم تصفية الطلبات المدفوعة وفحص الطلب المسترد ORD-1004.',
      'Confirm SELECT returns 7 total orders and WHERE status = ''paid'' returns 6 orders (excluding ORD-1004).',
      'تأكّد أن الاستعلام العام يعيد 7 طلبات وأن التصفية بالحالة paid تعيد 6 طلبات مع استبعاد ORD-1004.'),
    (10, 'sql-query-and-idempotency', 'sql-aggregates-and-joins', true, false, false, 2160, 0,
      'Aggregate totals & join customer segments',
      'التجميع وربط الجداول عبر JOIN',
      'Join orders with customers on customer_id and compute COUNT and SUM(amount_piastres) grouped by customer segment.',
      'اربط جدول الطلبات بجدول العملاء عبر customer_id واحسب عدد الطلبات وإجمالي الإيرادات مجمّعة حسب شريحة العميل.',
      'Answer the business question accurately with SQL JOIN and GROUP BY queries.',
      'الإجابة عن سؤال العمل بدقة باستخدام SQL JOIN وGROUP BY.',
      'Run a JOIN + GROUP BY query on orders and customers filtering status = ''paid'' to compute orders and revenue per segment.',
      'نفّذ استعلام JOIN مع GROUP BY بين orders وcustomers لحساب عدد الطلبات وإجمالي الإيرادات المدفوعة لكل شريحة.',
      'business segment = 3 paid orders / 126100 piastres (1261.00 EGP); retail segment = 3 paid orders / 44000 piastres (440.00 EGP).',
      'شريحة business: 3 طلبات مدفوعة / 126100 قرش (1261.00 جنيه)؛ شريحة retail: 3 طلبات مدفوعة / 44000 قرش (440.00 جنيه).'),
    (11, 'sql-query-and-idempotency', 'idempotent-reloads', true, false, false, 1920, 190,
      'Make pipeline reruns idempotent',
      'جعل إعادة التشغيل متكررة وآمنة',
      'Use INSERT OR IGNORE on the primary key so rerunning the pipeline on the same file never duplicates orders or inflates totals.',
      'استخدم INSERT OR IGNORE على المفتاح الأساسي بحيث لا يؤدي إعادة تشغيل المسار على نفس الملف إلى تكرار الطلبات أو تضخيم المجاميع.',
      'Design loads that produce identical stored counts and totals on Run 1 and Run 2.',
      'تصميم تحميل يعطي نفس الأعداد والمجاميع تماماً في التشغيل الأول والثاني.',
      'Update your insert statement to INSERT OR IGNORE, track cursor.rowcount == 1 vs skipped duplicates, and run the pipeline twice on the same DB.',
      'حدّث أمر الإدخال إلى INSERT OR IGNORE مع حساب الصفوف المضافة والمتخطاة، ثم شغّل السكربت مرتين على نفس قاعدة البيانات.',
      'Run 1 inserts 7 rows (1 duplicate); Run 2 inserts 0 rows (8 duplicates skipped); stored COUNT(*) stays 7.',
      'التشغيل الأول يضيف 7 صفوف (1 مكرر)؛ التشغيل الثاني يضيف 0 صف (8 متكررة)، ويبقى العدد المخزن 7.'),
    (12, 'quality-and-capstone', 'pipeline-quality-checks', true, false, false, 2400, 100,
      'Verify counts, rejections & business totals',
      'فحص جودة البيانات والمجاميع',
      'Assert source_rows == accepted_rows + rejected_rows, check stored counts, and compare SQL totals across both pipeline runs.',
      'تحقّق برمجياً من توازن عدد صفوف المصدر مع المقبول والمرفوض، ومن ثبات إجمالي الطلبات والإيرادات عبر التشغيلين.',
      'Build automated post-load checks that catch silent drops, duplicate inflation, or rounding mismatches.',
      'بناء فحوصات تلقائية بعد التحميل لاكتشاف أي نقص صامت أو تضخم أو خطأ تقريب.',
      'Add SQL verification queries after the load checking total accepted piastres, paid revenue, and rejected_orders counts.',
      'أضف استعلامات التحقق بعد التحميل لفحص إجمالي القروش المقبولة وإيرادات paid وعدد الصفوف في rejected_orders.',
      'Confirm total accepted order value = 194100 piastres (1941.00 EGP) and paid revenue = 170100 piastres (1701.00 EGP) on both runs.',
      'تأكّد أن إجمالي قيمة الطلبات المقبولة = 194100 قرشاً (1941.00 جنيه) وإيرادات paid = 170100 قرشاً (1701.00 جنيه) في التشغيلين.'),
    (13, 'quality-and-capstone', 'capstone-report-and-diagnosis', true, true, true, 2640, 100,
      'Capstone: Final report & failure diagnosis',
      'المشروع النهائي: التقرير وتشخيص الأعطال',
      'Run your finished pipeline twice, inspect the final segment summary, and explain how to diagnose a malformed or missing-key failure.',
      'شغّل خط الأنابيب النهائي مرتين، استخرج تقرير الشرائح النهائي، واشرح كيفية تشخيص عطل قيمة غير صالحة أو مفتاح مفقود.',
      'Deliver a complete, repeatable CSV-to-SQLite pipeline and explain failure diagnosis clearly.',
      'تسليم خط أنابيب كامل قابل للتكرار من CSV إلى SQLite مع شرح تشخيص الأعطال بوضوح.',
      'Finish starter_pipeline.py (or compare against the worked solution), run it twice against orders_raw.csv, and write a brief failure diagnosis for ORD-1007.',
      'أكمل starter_pipeline.py وشغّله مرتين على orders_raw.csv، ثم قارن مخرجاتك بالحل المرجعي واكتب تشخيصاً مختصراً لعطل الصف ORD-1007.',
      'Compare with reference_pipeline.py: Run 1 = 7 inserted / 4 rejected / 1 duplicate; Run 2 = 0 inserted / 7 stored / 1701.00 EGP paid revenue.',
      'قارن مع reference_pipeline.py: التشغيل الأول 7 مضافة و4 مرفوضة و1 مكرر؛ التشغيل الثاني 0 مضافة مع بقاء 7 صفوف و1701.00 جنيه إيرادات مدفوعة.'),
    (14, 'quality-and-capstone', 'beyond-sqlite-next-directions', false, false, false, 2880, 100,
      'Optional: Beyond SQLite (orchestration & warehouses)',
      'اختياري: ما بعد SQLite (الجدولة ومستودعات البيانات)',
      'Preview how this exact pattern—validation, idempotent keys, and SQL checks—scales to PostgreSQL, scheduled pipelines, and analytics warehouses.',
      'نظرة مستقبلية على انتقال نفس المبادئ—التحقق، مفاتيح منع التكرار، وفحوصات SQL—إلى PostgreSQL وجدولة المهام ومستودعات البيانات.',
      'Connect your SQLite pipeline fundamentals to production data engineering tools.',
      'ربط أساسيات خط أنابيب SQLite بأدوات هندسة البيانات الإنتاجية.',
      'Optional reflection: note which part of your script corresponds to Extract, Validate, Load, and Data Quality testing.',
      'نشاط اختياري: حدّد في ملاحظاتك أي جزء من السكربت يمثّل الاستخراج والتحقق والتحميل وفحص الجودة.',
      'You can map your single Python script to standard ELT/ETL stages.',
      'تستطيع ربط كل دالة في السكربت بمراحل ETL/ELT القياسية.')
  ) as skills_data(
    sort_order, module_slug, slug, required, is_capstone, dataset_downloadable, pos_x, pos_y,
    title_en, title_ar, description_en, description_ar, outcome_en, outcome_ar,
    exercise_en, exercise_ar, answer_check_en, answer_check_ar
  ) loop
    insert into public.skills(slug, title, description, exercise)
    values (s.slug, s.title_ar, s.description_ar, s.exercise_ar)
    on conflict (slug) do nothing;

    select id into strict v_skill_id from public.skills where slug = s.slug;

    insert into public.official_nodes(
      release_id, skill_id, module_id, required, pos_x, pos_y, sort_order,
      title_en, title_ar, description_en, description_ar,
      outcome_en, outcome_ar, exercise_en, exercise_ar,
      answer_check_en, answer_check_ar, is_capstone, dataset_downloadable
    )
    values (
      v2_id, v_skill_id, (v_mods->>s.module_slug)::uuid, s.required, s.pos_x, s.pos_y, s.sort_order,
      s.title_en, s.title_ar, s.description_en, s.description_ar,
      s.outcome_en, s.outcome_ar, s.exercise_en, s.exercise_ar,
      s.answer_check_en, s.answer_check_ar, s.is_capstone, s.dataset_downloadable
    )
    returning id into v_node_id;

    v_nodes := v_nodes || jsonb_build_object(s.slug, v_node_id::text);
  end loop;

  for r in select * from (values
    ('business-question-and-dataset', '6TFJs9uzEjI', 'Learn Python in Arabic #065 - Files Handling Part One Intro', 'primary', 0),
    ('python-csv-inspection', '9ZU9FQQbOYE', 'Learn Python in Arabic #066 - Files Handling Part 2 Read Files', 'primary', 0),
    ('python-csv-inspection', 'lSRBhjLzNWw', 'Learn Python By Examples - Convert Text To CSV And Control Columns', 'alternate', 1),
    ('parse-dates-and-money', 'NH7Qd1_IGqM', 'Learn Python in Arabic #079 - Date And Time Introduction', 'primary', 0),
    ('parse-dates-and-money', 'Qa6p-eQ7k0U', 'Learn Python in Arabic #080 - Date And Time Format Date', 'alternate', 1),
    ('handle-malformed-rows', 'LBf_8txij3I', 'Learn Python in Arabic #091 - Exceptions Handling Try, Except, Else, Finally', 'primary', 0),
    ('business-key-and-duplicates', 'Q37DX3-tuVg', 'Learn MySQL In Arabic #15 - Constraint - Primary Key', 'primary', 0),
    ('relational-tables', '7F_4DYQG6LM', 'Learn Python in Arabic #117 - Databases - Intro About Databases', 'primary', 0),
    ('relational-tables', 'QJx4CLYzeSI', 'Learn MySQL In Arabic #13 - Constraint - Intro', 'alternate', 1),
    ('sqlite-connection-and-ddl', 'UokVrMqeu4o', 'Learn Python in Arabic #118 - Databases - SQLite Create Database And Connect', 'primary', 0),
    ('sqlite-connection-and-ddl', '7nq3k6iPnY0', 'Learn MySQL In Arabic #16 - Constraint - Foreign Key Intro', 'alternate', 1),
    ('sql-insert', 'JCjGtiKCYO4', 'Learn Python in Arabic #119 - Databases - SQLite Insert Data Into Database', 'primary', 0),
    ('sql-select', 'vYkNQmwGTpQ', 'Learn Python in Arabic #120 - Databases - SQLite Retrieve Data From Database', 'primary', 0),
    ('sql-aggregates-and-joins', 'BBCee4l9NNo', 'Learn MySQL in Arabic #46 - Group Order And Having', 'primary', 0),
    ('sql-aggregates-and-joins', 'UmmI7FJquRc', 'Learn MySQL in Arabic #49 - Inner Join', 'alternate', 1),
    ('idempotent-reloads', '8B9EZt-4980', 'Learn Python in Arabic #122 - Databases - SQLite Update And Delete From Database', 'primary', 0),
    ('pipeline-quality-checks', '4dhxFHgsLyY', 'Learn Python in Arabic #121 - Databases - SQLite Training On Everything', 'primary', 0),
    ('capstone-report-and-diagnosis', 'U2ePyJsiVdw', 'Learn Python in Arabic #093 - Debugging Code', 'primary', 0),
    ('capstone-report-and-diagnosis', 'vcy5y04okBA', 'Learn Python in Arabic #123 - Databases - SQLite Create Skills App Part 1', 'alternate', 1),
    ('beyond-sqlite-next-directions', 'vcy5y04okBA', 'Learn Python in Arabic #123 - Databases - SQLite Create Skills App Part 1', 'primary', 0)
  ) as res(skill_slug, youtube_id, title, role, sort_order) loop
    insert into public.resources(
      youtube_id, title, channel_name, language, state, source_url, link_verified_at
    )
    values (
      r.youtube_id,
      r.title,
      'Elzero Web School',
      'ar',
      'published',
      'https://www.youtube.com/watch?v=' || r.youtube_id,
      now()
    )
    on conflict (youtube_id) do update set
      source_url = excluded.source_url,
      link_verified_at = coalesce(public.resources.link_verified_at, now());

    select id into strict v_res_id from public.resources where youtube_id = r.youtube_id;

    insert into public.official_node_resources(release_id, node_id, resource_id, role, sort_order)
    values (
      v2_id,
      (v_nodes->>r.skill_slug)::uuid,
      v_res_id,
      r.role,
      r.sort_order
    )
    on conflict do nothing;
  end loop;

  for e in select * from (values
    ('business-question-and-dataset', 'python-csv-inspection'),
    ('python-csv-inspection', 'parse-dates-and-money'),
    ('parse-dates-and-money', 'handle-malformed-rows'),
    ('handle-malformed-rows', 'business-key-and-duplicates'),
    ('business-key-and-duplicates', 'relational-tables'),
    ('relational-tables', 'sqlite-connection-and-ddl'),
    ('sqlite-connection-and-ddl', 'sql-insert'),
    ('sql-insert', 'sql-select'),
    ('sql-select', 'sql-aggregates-and-joins'),
    ('sql-insert', 'idempotent-reloads'),
    ('sql-aggregates-and-joins', 'pipeline-quality-checks'),
    ('idempotent-reloads', 'pipeline-quality-checks'),
    ('pipeline-quality-checks', 'capstone-report-and-diagnosis'),
    ('capstone-report-and-diagnosis', 'beyond-sqlite-next-directions')
  ) as edges(src_slug, tgt_slug) loop
    insert into public.official_edges(release_id, source_id, target_id)
    values (
      v2_id,
      (v_nodes->>e.src_slug)::uuid,
      (v_nodes->>e.tgt_slug)::uuid
    );
  end loop;

  perform public.publish_release(v2_id);
end $$;

revoke all on function public.seed_data_engineering_v2() from public, anon, authenticated;

-- Automatically upgrade existing installations that already have Release 1.
select public.seed_data_engineering_v2();
