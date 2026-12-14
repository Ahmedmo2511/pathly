"use client";
export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <main className="fallback">
      <h1>Focuzzz could not load this page</h1>
      <p lang="ar" dir="rtl">
        تعذّر تحميل الصفحة.
      </p>
      <button className="primary" onClick={retry}>
        Retry · إعادة المحاولة
      </button>
    </main>
  );
}
