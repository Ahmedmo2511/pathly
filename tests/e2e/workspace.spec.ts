import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

test.use({ colorScheme: "light" });

test("fresh English guest visits /, switches language & dark mode, and sees public catalog only", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  await expect(
    page.getByRole("link", { name: "Explore roadmaps" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Start a Pomodoro" }),
  ).toBeVisible();
  await expect(
    page.getByRole("banner").getByRole("link", { name: "Sign in" }),
  ).toBeVisible();

  // Public catalog endpoints work for guests; private endpoints stay locked
  const tracksRes = await page.request.get("/api/v1/tracks");
  expect(tracksRes.status()).toBe(200);
  const { data: trackList } = await tracksRes.json();
  expect(trackList).toHaveLength(1);

  const mapRes = await page.request.get(
    `/api/v1/tracks/${trackList[0].id}/map`,
  );
  expect(mapRes.status()).toBe(200);
  const { data: roadmap } = await mapRes.json();
  expect(roadmap.topics).toHaveLength(14);
  expect(roadmap.modules).toHaveLength(5);
  expect(roadmap.topics[0].title).toBe(
    "Understand the dataset & business question",
  );

  for (const endpoint of [
    "/api/v1/me",
    "/api/v1/tasks",
    "/api/v1/sessions/active",
    "/api/v1/analytics",
  ]) {
    expect((await page.request.get(endpoint)).status()).toBe(401);
  }
  for (const [origin, status] of [
    [new URL(page.url()).origin, 401],
    ["https://unrelated.example", 403],
  ] as const) {
    const response = await page.request.post("/api/v1/tasks", {
      headers: { Origin: origin },
      data: {},
    });
    expect(response.status()).toBe(status);
  }

  // Switch to Arabic and verify persistence across reload
  await page.getByRole("button", { name: "العربية" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(
    page.getByRole("link", { name: "استكشف المسارات" }),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

  // Switch back to English and verify persistence
  await expect(
    page.getByRole("heading", { name: "هندسة البيانات" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");

  // Toggle dark mode and verify persistence across reload & navigation
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("link", { name: "Roadmap", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("light is the default, system follows the device and explicit light persists", async ({
  browser,
  baseURL,
}) => {
  const darkContext = await browser.newContext({
    baseURL,
    colorScheme: "dark",
  });
  try {
    const page = await darkContext.newPage();
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.goto("/preferences");
    await page.getByRole("button", { name: "Use system theme" }).click();
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    await expect(
      page.getByRole("button", { name: "Switch to light mode" }),
    ).toBeVisible();
    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.getByRole("button", { name: "Switch to light mode" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  } finally {
    await darkContext.close();
  }
});

test("guest browses roadmap, dismisses invite, runs local Pomodoro across refresh and sign-up without server stats", async ({
  page,
}) => {
  const sessionRequests: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/api/v1/sessions")) {
      sessionRequests.push(`${req.method()} ${req.url()}`);
    }
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Start a Pomodoro" }).click();
  await expect(page.getByRole("timer")).toBeVisible();

  await page.getByRole("link", { name: "Explore roadmaps" }).click();
  await expect(page).toHaveURL(/\/roadmap/);
  await expect(page.getByRole("timer")).toBeVisible();
  await expect(page.getByText("Arabic video").first()).toBeVisible();
  await expect(
    page.getByText(
      "You can study without an account. Sign up to save your progress and see your study stats.",
    ),
  ).toBeVisible();

  // Dismiss invite and reload: timer survives and invite stays dismissed
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(
    page.getByText(
      "You can study without an account. Sign up to save your progress and see your study stats.",
    ),
  ).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole("timer")).toBeVisible();
  await expect(
    page.getByText(
      "You can study without an account. Sign up to save your progress and see your study stats.",
    ),
  ).toHaveCount(0);

  // Pause & resume locally
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  expect(sessionRequests).toEqual([]);

  // Sign up during active guest timer: finishes locally without retroactive credit
  await page.getByRole("link", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/sign-in\?mode=signup/);
  const email = "pathly-" + randomUUID() + "@example.com";
  const password = "Pathly-test-" + randomUUID();
  await page.getByLabel("Display name").fill("Guest Graduate");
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
  await expect(page.getByRole("timer")).toBeVisible();
  await expect(
    page.getByText("Finishing local timer (not saved to stats)"),
  ).toBeVisible();

  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByRole("timer")).toHaveCount(0);
  expect(sessionRequests).toEqual([]);

  const analyticsRes = await page.request.get("/api/v1/analytics");
  expect(analyticsRes.status()).toBe(200);
  const { data: analytics } = await analyticsRes.json();
  const totalSeconds = analytics.days.reduce(
    (sum: number, d: { focusSeconds: number }) => sum + d.focusSeconds,
    0,
  );
  expect(totalSeconds).toBe(0);
});

async function signUp(page: Page) {
  await page.goto("/sign-in");
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  const email = "pathly-" + randomUUID() + "@example.com",
    password = "Pathly-test-" + randomUUID();
  await page.getByLabel("Display name").fill("Pathly Test");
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
  return { email, password };
}

test("new account created after switching to Arabic starts in Arabic RTL", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "العربية" }).click();
  await page
    .getByRole("banner")
    .getByRole("link", { name: "إنشاء حساب" })
    .click();
  const email = "pathly-" + randomUUID() + "@example.com";
  const password = "Pathly-test-" + randomUUID();
  await page.getByLabel("اسم العرض").fill("متعلم جديد");
  await page.getByLabel("البريد الإلكتروني").fill(email);
  await page.getByLabel("كلمة المرور", { exact: true }).fill(password);
  await page.getByLabel("تأكيد كلمة المرور").fill(password);
  await page.locator('input[name="terms"]').check();
  await page
    .locator("form")
    .getByRole("button", { name: "إنشاء حساب", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "خطة اليوم" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
});

test("a learner signs up, plans, studies, updates a profile, and signs back in", async ({
  page,
}) => {
  const { email, password } = await signUp(page);
  await page.getByLabel("New task").fill("Practice SELECT");
  await page.getByLabel("Add task").click();
  await page.getByRole("checkbox", { name: "Practice SELECT" }).check();
  await expect(
    page.getByRole("checkbox", { name: "Practice SELECT" }),
  ).toBeEnabled();
  await page.reload();
  await expect(
    page.getByRole("checkbox", { name: "Practice SELECT" }),
  ).toBeChecked();
  await page.getByRole("link", { name: "Roadmap", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Open on YouTube" }),
  ).toHaveAttribute("href", /youtube.com\/watch\?v=/);
  await page.getByRole("button", { name: "Mark complete" }).click();
  await expect(
    page.getByRole("button", { name: "Reopen skill" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Profile" }).click();
  await page.getByLabel("Display name").fill("Updated Learner");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status")).toHaveText("Changes saved.");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/sign-in/);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  if (await page.locator('input[name="confirm"]').count()) {
    await page.getByLabel("Confirm password").fill(password);
    await page.locator('input[name="terms"]').check();
  }
  await page
    .locator("form")
    .getByRole("button", { name: "Sign in", exact: true })
    .click();
  await expect(
    page.getByText("Updated Learner", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Practice SELECT" }),
  ).toBeChecked();
});

test("two live accounts have separate plans and owner-only task commands", async ({
  page,
  browser,
  baseURL,
}) => {
  await signUp(page);
  const headers = {
    Origin: new URL(page.url()).origin,
    "Idempotency-Key": randomUUID(),
  };
  const created = await page.request.post("/api/v1/tasks", {
    headers,
    data: { title: "My private exercise" },
  });
  expect(created.status()).toBe(201);
  const { data: task } = await created.json();
  const second = await browser.newContext({ baseURL });
  try {
    const other = await second.newPage();
    await signUp(other);
    const listed = await other.request.get("/api/v1/tasks");
    expect((await listed.json()).data).toEqual([]);
    const denied = await other.request.patch("/api/v1/tasks/" + task.id, {
      headers,
      data: { state: "completed", expectedRevision: 1 },
    });
    expect(denied.status()).toBe(404);
    const own = await page.request.get("/api/v1/tasks");
    expect((await own.json()).data[0]).toMatchObject({
      id: task.id,
      state: "open",
    });
  } finally {
    await second.close();
  }
});

test("learner manages tasks and runs a focus session", async ({ page }) => {
  await signUp(page);

  await page.getByRole("link", { name: "My tasks" }).click();
  await expect(page.getByRole("heading", { name: "My tasks" })).toBeVisible();

  const createForm = page.getByRole("form", { name: "Create task" });
  await createForm.getByLabel("New task title").fill("Study SQL indexes");
  await createForm.getByLabel("Priority").selectOption("3");
  await createForm.getByLabel("Estimate (minutes)").fill("25");
  await createForm.getByRole("button", { name: "Add task" }).click();
  await expect(
    page.getByRole("checkbox", { name: "Study SQL indexes" }),
  ).toBeVisible();

  // Create a second task to move to tomorrow, and a third task to archive
  await createForm.getByLabel("New task title").fill("Read docs tomorrow");
  await createForm.getByRole("button", { name: "Add task" }).click();
  await expect(
    page.getByRole("checkbox", { name: "Read docs tomorrow" }),
  ).toBeVisible();

  await createForm.getByLabel("New task title").fill("Temporary task");
  await createForm.getByRole("button", { name: "Add task" }).click();
  await expect(
    page.getByRole("checkbox", { name: "Temporary task" }),
  ).toBeVisible();

  // Edit first task title
  await page
    .getByRole("button", { name: "Options: Study SQL indexes" })
    .click();
  await page.getByRole("button", { name: "Edit or reschedule" }).click();
  await page
    .getByLabel("Task title", { exact: true })
    .fill("Study SQL B-Tree indexes");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByRole("checkbox", { name: "Study SQL B-Tree indexes" }),
  ).toBeVisible();

  // Move second task to tomorrow -> appears under Upcoming
  await page
    .getByRole("button", { name: "Options: Read docs tomorrow" })
    .click();
  await page.getByRole("button", { name: "Move to tomorrow" }).click();
  await expect(
    page.locator(".plan").getByRole("checkbox", { name: "Read docs tomorrow" }),
  ).toHaveCount(0);
  await expect(
    page
      .locator("section", {
        has: page.getByRole("heading", { name: "Upcoming" }),
      })
      .getByRole("checkbox", { name: "Read docs tomorrow" }),
  ).toBeVisible();

  // Archive temporary task
  await page.getByRole("button", { name: "Options: Temporary task" }).click();
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(
    page.getByRole("checkbox", { name: "Temporary task" }),
  ).toHaveCount(0);

  // Start focus on the edited task
  await page
    .getByRole("button", { name: "Start focus: Study SQL B-Tree indexes" })
    .click();
  await expect(page.getByRole("timer")).toBeVisible();

  // Pause -> Resume -> Stop
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByRole("timer")).toHaveCount(0);

  // Add a roadmap skill to today's plan
  const confirmation = page.getByText(
    "Focus session completed and time saved.",
    { exact: true },
  );
  await expect(confirmation).toBeVisible();
  await expect(confirmation).toHaveCSS("position", "fixed");
  await expect(confirmation).toBeHidden({ timeout: 8000 });
  await page.getByRole("link", { name: "Roadmap", exact: true }).click();
  await page.getByRole("button", { name: "Add to today's plan" }).click();
  await expect(page.getByText("Added to today's plan.")).toBeVisible();

  // Return to Today and verify focus card and added skill task are visible
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your focus" })).toBeVisible();
  await expect(
    page.getByRole("checkbox", {
      name: "Understand the dataset & business question",
    }),
  ).toBeVisible();
});

test("learner explores expanded 14-skill roadmap, switches language, downloads CSV, and checks answer", async ({
  page,
}) => {
  await page.goto("/roadmap");
  await expect(
    page.getByRole("heading", {
      name: "Understand the dataset & business question",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Project Brief & Raw CSV" }),
  ).toBeVisible();

  const csvLink = page.getByRole("link", { name: /orders_raw\.csv/i });
  await expect(csvLink).toBeVisible();
  const csvHref = await csvLink.getAttribute("href");
  expect(csvHref).toBe("/curriculum/orders-pipeline/orders_raw.csv");
  const csvRes = await page.request.get(csvHref!);
  expect(csvRes.status()).toBe(200);
  expect(await csvRes.text()).toContain("ORD-1001");

  await expect(page.getByText("Practice exercise")).toBeVisible();
  await page.getByText("Check your answer").click();
  await expect(page.locator("details.answer-check p")).toBeVisible();
  await page.getByText("Check your answer").click();
  await expect(page.locator("details.answer-check p")).toBeHidden();

  await page.getByRole("button", { name: "العربية" }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(
    page.getByRole("heading", {
      name: "فهم مجموعة البيانات وسؤال العمل",
    }),
  ).toBeVisible();
  await page.getByText("تحقّق من إجابتك").click();
  await expect(page.locator("details.answer-check p")).toBeVisible();
});

test("task board moves persist between views and across reloads", async ({
  page,
}) => {
  await signUp(page);
  await page.goto("/tasks");
  await page.getByRole("button", { name: "Board", exact: true }).click();
  await page.getByLabel("New task title").fill("Plan project");
  await page.getByRole("button", { name: "Add task", exact: true }).click();
  const card = page.locator(".board-card").filter({ hasText: "Plan project" });
  const checkbox = page.getByRole("checkbox", { name: "Plan project" });
  for (const lane of ["later", "done", "today"]) {
    await expect(checkbox).toBeEnabled();
    const target = page.locator('[data-lane="' + lane + '"]');
    const response = page.waitForResponse(
      (r) =>
        r.request().method() === "PATCH" && r.url().includes("/api/v1/tasks/"),
    );
    await card.dragTo(target.locator("h2"));
    expect((await response).ok()).toBeTruthy();
    await expect(target).toContainText("Plan project");
    await page.reload();
    await expect(target).toContainText("Plan project");
  }
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(checkbox).not.toBeChecked();
  await expect(page.locator(".board-card")).toHaveCount(0);
});
