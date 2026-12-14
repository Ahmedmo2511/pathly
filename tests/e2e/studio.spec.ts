import { test, expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

function runSql(sql: string) {
  return execFileSync(
    "docker",
    [
      "exec",
      "-i",
      process.env.FOCUZZZ_TEST_CONTAINER === "supabase_db_focuzzzqa"
        ? "supabase_db_focuzzzqa"
        : "supabase_db_pathly",
      "psql",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-tAc",
      sql,
    ],
    { encoding: "utf8" },
  ).trim();
}

async function signUp(page: Page, displayName: string) {
  await page.goto("/sign-in?mode=signup");
  const email = `pathly-studio-${randomUUID()}@example.com`;
  const password = `Pathly-studio-${randomUUID()}`;
  await page.getByLabel("Display name").fill(displayName);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  if (await page.locator('input[name="confirm"]').count()) {
    await page.getByLabel("Confirm password").fill(password);
    await page.locator('input[name="terms"]').check();
  }
  await page
    .locator("form")
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Today’s plan" }),
  ).toBeVisible();
  return email;
}

test("curator/admin edits, previews, validates, and publishes an isolated track while guest sees v1 until publish", async ({
  page,
  browser,
  baseURL,
}) => {
  const slugSuffix = randomUUID().slice(0, 8);
  const trackSlug = `e2e-track-${slugSuffix}`;
  const skillSlug = `e2e-skill-${slugSuffix}`;

  runSql(`
    do $$
    declare
      v_track uuid; v_rel uuid; v_mod uuid; v_skill uuid; v_node uuid; v_res uuid;
    begin
      insert into public.tracks(slug, title, description, title_en, description_en)
      values ('${trackSlug}', 'مسار اختبار معزول', 'وصف أولي', 'Isolated E2E Track', 'Isolated track for E2E studio test.')
      returning id into v_track;

      insert into public.roadmap_releases(track_id, version, state, revision, summary_en, summary_ar)
      values (v_track, 1, 'draft', 1, 'v1 summary', 'ملخص 1')
      returning id into v_rel;

      insert into public.release_modules(release_id, slug, title_en, title_ar, sort_order)
      values (v_rel, 'e2e-mod', 'Module One', 'الوحدة الأولى', 1)
      returning id into v_mod;

      insert into public.skills(slug, title, description, exercise)
      values ('${skillSlug}', 'عنوان قديم', 'شرح قديم', 'تمرين أصلي')
      returning id into v_skill;

      insert into public.official_nodes(
        release_id, skill_id, module_id, required, pos_x, pos_y, sort_order,
        title_en, title_ar, description_en, description_ar,
        outcome_en, outcome_ar, exercise_en, exercise_ar,
        answer_check_en, answer_check_ar
      ) values (
        v_rel, v_skill, v_mod, true, 0, 100, 1,
        'Original Skill Title', 'عنوان قديم', 'Original explanation', 'شرح قديم',
        'Original outcome', 'نتيجة أصلية', 'Original exercise', 'تمرين أصلي',
        'Original check', 'تحقق أصلي'
      ) returning id into v_node;

      select id into v_res from public.resources where youtube_id = '7F_4DYQG6LM' limit 1;
      insert into public.official_node_resources(release_id, node_id, resource_id, role, sort_order)
      values (v_rel, v_node, v_res, 'primary', 0);

      perform public.publish_release(v_rel);
    end $$;
  `);
  const trackId = runSql(
    `select id from public.tracks where slug = '${trackSlug}';`,
  );

  const guestContext = await browser.newContext({ baseURL });
  const learnerContext = await browser.newContext({ baseURL });

  try {
    // 1. Ordinary learner cannot access Studio UI or API
    const learnerPage = await learnerContext.newPage();
    await signUp(learnerPage, "Ordinary Learner");
    await expect(learnerPage.getByRole("link", { name: "Studio" })).toHaveCount(
      0,
    );
    await learnerPage.goto("/studio");
    await expect(
      learnerPage.getByRole("heading", { name: "Editorial access required" }),
    ).toBeVisible();
    expect(
      (await learnerPage.request.get("/api/v1/studio/tracks")).status(),
    ).toBe(403);

    // 2. Grant designated test admin role and open Studio
    const adminEmail = await signUp(page, "Studio Admin");
    runSql(`
      insert into public.platform_roles(user_id, role)
      select id, 'admin' from auth.users where email = '${adminEmail}'
      on conflict do nothing;
    `);
    await page.reload();
    await page.getByRole("link", { name: "Studio" }).click();
    await expect(
      page.getByRole("heading", { name: "Curriculum & release studio" }),
    ).toBeVisible();

    const trackCard = page.locator("section.studio-track", {
      has: page.getByRole("heading", { name: "Isolated E2E Track" }),
    });
    await trackCard
      .getByRole("button", { name: /Create draft from v1/ })
      .click();
    await expect(page).toHaveURL(/\/studio\/releases\//);

    // 3. Edit EN title, AR exercise, and primary resource, then Save & Preview
    await page.getByLabel("Title (EN)").fill("Updated Published Skill");
    await page.getByLabel("Exercise (AR)").fill("تمرين عربي محدّث من المحرّر");
    await page
      .getByLabel("YouTube URL or ID")
      .first()
      .fill("https://www.youtube.com/watch?v=JCjGtiKCYO4");

    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved.")).toBeVisible();

    await page.getByRole("tab", { name: "Preview (EN)" }).click();
    await expect(
      page.locator(".preview-frame").getByRole("heading", {
        name: "Updated Published Skill",
      }),
    ).toBeVisible();

    await page.getByRole("tab", { name: "Preview (AR)" }).click();
    await expect(
      page.locator(".preview-frame").getByText("تمرين عربي محدّث من المحرّر"),
    ).toBeVisible();

    // 4. Separate guest browser context STILL sees v1 BEFORE publication
    const guestPage = await guestContext.newPage();
    await guestPage.goto(`/roadmap?track=${trackSlug}`);
    await expect(
      guestPage.getByRole("heading", { name: "Original Skill Title" }),
    ).toBeVisible();
    const beforeMap = await (
      await guestPage.request.get(`/api/v1/tracks/${trackId}/map`)
    ).json();
    expect(beforeMap.data.topics[0].title).toBe("Original Skill Title");
    expect(beforeMap.data.topics[0].resources[0].youtube_id).toBe(
      "7F_4DYQG6LM",
    );

    // 5. Validate, submit, and publish in Studio
    await page.getByRole("tab", { name: "Edit draft" }).click();
    await page.getByRole("button", { name: "Validate" }).click();
    await expect(page.getByText("Validation passed.")).toBeVisible();
    await page.getByRole("button", { name: "Submit for review" }).click();
    await expect(page.getByText("Draft submitted for review.")).toBeVisible();
    await page.getByRole("button", { name: "Publish release" }).click();
    await expect(
      page.getByText("Release published to learners."),
    ).toBeVisible();

    // 6. Guest context NOW sees all 3 published changes together
    await guestPage.reload();
    await expect(
      guestPage.getByRole("heading", { name: "Updated Published Skill" }),
    ).toBeVisible();
    await guestPage.getByRole("button", { name: "العربية" }).click();
    await expect(
      guestPage.getByText("تمرين عربي محدّث من المحرّر"),
    ).toBeVisible();

    const afterMap = await (
      await guestPage.request.get(`/api/v1/tracks/${trackId}/map`)
    ).json();
    expect(afterMap.data.version).toBe(2);
    expect(afterMap.data.topics[0].resources[0].youtube_id).toBe("JCjGtiKCYO4");
  } finally {
    await guestContext.close();
    await learnerContext.close();
    runSql(`
      alter table public.roadmap_releases disable trigger immutable_release;
      alter table public.official_nodes disable trigger editable_nodes;
      alter table public.official_edges disable trigger editable_edges;
      alter table public.release_modules disable trigger editable_modules;
      alter table public.official_node_resources disable trigger editable_node_resources;
      update public.tracks set current_release_id = null where slug = '${trackSlug}';
      delete from public.official_node_resources where release_id in (select id from public.roadmap_releases where track_id = '${trackId}');
      delete from public.official_edges where release_id in (select id from public.roadmap_releases where track_id = '${trackId}');
      delete from public.official_nodes where release_id in (select id from public.roadmap_releases where track_id = '${trackId}');
      delete from public.release_modules where release_id in (select id from public.roadmap_releases where track_id = '${trackId}');
      delete from public.editorial_audit where track_id = '${trackId}';
      delete from public.roadmap_releases where track_id = '${trackId}';
      delete from public.tracks where slug = '${trackSlug}';
      delete from public.skills where slug = '${skillSlug}';
      alter table public.roadmap_releases enable trigger immutable_release;
      alter table public.official_nodes enable trigger editable_nodes;
      alter table public.official_edges enable trigger editable_edges;
      alter table public.release_modules enable trigger editable_modules;
      alter table public.official_node_resources enable trigger editable_node_resources;
    `);
  }
});
