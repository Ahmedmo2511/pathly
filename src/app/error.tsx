"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="fallback">
      <h1>Pathly could not load this page</h1>
      <p lang="ar" dir="rtl">
        تعذّر تحميل الصفحة.
      </p>
      <button className="primary" onClick={reset}>
        Retry · إعادة المحاولة
      </button>
    </main>
  );
}
