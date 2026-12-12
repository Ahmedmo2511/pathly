-- Development and staging starter catalog. Run as one transaction; reruns preserve published releases.
do $$
declare
  v_track_id uuid;
  release_id uuid;
  mod_id uuid;
  skill_id uuid;
  resource_id uuid;
  node_id uuid;
  previous_node uuid;
  lesson record;
begin
  insert into public.tracks(slug, title, description, title_en, description_en)
  values (
    'data-engineering',
    'هندسة البيانات',
    'ابنِ أول خط أنابيب بيانات عملي باستخدام Python وSQLite: من فحص ملف الطلبات CSV وتنظيفه إلى تحميله بشكل متكرر وتوليد تقارير SQL موثوقة.',
    'Data Engineering',
    'Build your first repeatable Python and SQLite orders pipeline: inspect raw CSV files, validate records, load idempotently, and verify SQL reports.'
  )
  on conflict(slug) do nothing;

  select id into strict v_track_id from public.tracks where slug = 'data-engineering' for update;

  if not exists(select 1 from public.roadmap_releases r where r.track_id = v_track_id and version = 1) then
    insert into public.roadmap_releases(track_id, version, summary_en, summary_ar)
    values (
      v_track_id,
      1,
      'Initial 3-skill introduction to relational tables and SQLite.',
      'النسخة الأولى المبسطة من مسار الجداول وSQLite.'
    )
    returning id into release_id;

    insert into public.release_modules(release_id, slug, title_en, title_ar, summary_en, summary_ar, sort_order)
    values (
      release_id,
      'databases-basics',
      'Relational Basics',
      'أساسيات قواعد البيانات',
      'Introduction to tables, inserting rows, and querying SQLite from Python.',
      'مقدمة إلى الجداول وإدخال الصفوف والاستعلام من SQLite عبر Python.',
      1
    )
    returning id into mod_id;

    for lesson in select * from (values
      (1, 'relational-tables', 'Understanding tables', 'فهم الجداول',
       'Learn how databases organize records into rows and fields into columns.',
       'تعرّف على قاعدة البيانات والجدول والسجل والحقل.',
       'Distinguish tables, rows, columns, and column data types.',
       'التمييز بين الجداول والصفوف والأعمدة وأنواع الحقول.',
       'Design a table for books and choose a data type for each column.',
       'صمّم جدولاً للكتب على الورق وحدّد نوع كل حقل.',
       'Confirm your table includes a unique ID, title, and numeric/text column types.',
       'تأكّد أن جدولك يحتوي على معرّف فريد وعنوان وأنواع أعمدة واضحة.',
       '7F_4DYQG6LM', 'Learn Python in Arabic #117 - Databases - Intro About Databases'),
      (2, 'sql-insert', 'Inserting records', 'إدخال السجلات',
       'Use Python to add rows to a SQLite table and commit your changes.',
       'أضف صفوفاً إلى جدول SQLite باستخدام Python، ثم احفظ التغييرات.',
       'Insert rows safely using bound parameters and transactions.',
       'إدخال الصفوف بأمان باستخدام المعاملات المرتبطة.',
       'Create a books table and insert three books using bound parameters.',
       'أنشئ جدول الكتب في SQLite وأضف إليه ثلاثة كتب باستخدام معاملات مرتبطة.',
       'Confirm COUNT(*) equals 3 after committing.',
       'تأكّد أن COUNT(*) يساوي 3 بعد تنفيذ commit.',
       'JCjGtiKCYO4', 'Learn Python in Arabic #119 - Databases - SQLite Insert Data Into Database'),
      (3, 'sql-select', 'Retrieving data', 'استرجاع البيانات',
       'Write a query to retrieve records and read the results in Python.',
       'اكتب استعلاماً يسترجع السجلات واقرأ النتائج داخل Python.',
       'Retrieve ordered and filtered rows using SELECT queries.',
       'استرجاع الصفوف المرتبة والمصفاة عبر استعلامات SELECT.',
       'List your book titles, then retrieve one book by its ID.',
       'اعرض عناوين الكتب التي أضفتها ثم استرجع كتاباً واحداً باستخدام معرّفه.',
       'Confirm SELECT returns all 3 titles and WHERE id = ? returns 1 book.',
       'تأكّد أن SELECT يُعيد العناوين الثلاثة وWHERE id = ? يعيد كتاباً واحداً.',
       'vYkNQmwGTpQ', 'Learn Python in Arabic #120 - Databases - SQLite Retrieve Data From Database')
    ) as lessons(
      position, slug, title_en, title_ar, desc_en, desc_ar, out_en, out_ar,
      ex_en, ex_ar, chk_en, chk_ar, video, resource_title
    ) order by position loop
      insert into public.skills(slug, title, description, exercise)
      values (lesson.slug, lesson.title_ar, lesson.desc_ar, lesson.ex_ar)
      on conflict(slug) do nothing;
      select s.id into strict skill_id from public.skills s where s.slug = lesson.slug;

      insert into public.resources(youtube_id, title, channel_name, language, state, source_url, link_verified_at)
      values (lesson.video, lesson.resource_title, 'Elzero Web School', 'ar', 'published', 'https://www.youtube.com/watch?v=' || lesson.video, now())
      on conflict(youtube_id) do nothing;
      select r.id into strict resource_id from public.resources r where r.youtube_id = lesson.video;

      insert into public.skill_resources(skill_id, resource_id) values (skill_id, resource_id) on conflict do nothing;

      insert into public.official_nodes(
        release_id, skill_id, module_id, pos_x, pos_y, sort_order,
        title_en, title_ar, description_en, description_ar,
        outcome_en, outcome_ar, exercise_en, exercise_ar,
        answer_check_en, answer_check_ar
      )
      values (
        release_id, skill_id, mod_id,
        (lesson.position - 1) * 215,
        case when lesson.position = 2 then 100 else 0 end,
        lesson.position,
        lesson.title_en, lesson.title_ar, lesson.desc_en, lesson.desc_ar,
        lesson.out_en, lesson.out_ar, lesson.ex_en, lesson.ex_ar,
        lesson.chk_en, lesson.chk_ar
      )
      returning id into node_id;

      insert into public.official_node_resources(release_id, node_id, resource_id, role, sort_order)
      values (release_id, node_id, resource_id, 'primary', 0)
      on conflict do nothing;

      if previous_node is not null then
        insert into public.official_edges(release_id, source_id, target_id) values (release_id, previous_node, node_id);
      end if;
      previous_node := node_id;
    end loop;

    perform public.publish_release(release_id);
  end if;

  perform public.seed_data_engineering_v2();
end $$;
