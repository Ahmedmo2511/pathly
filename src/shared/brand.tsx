import Link from "next/link";
export function Brand() {
  return (
    <Link href="/" className="brand" aria-label="Pathly" dir="ltr">
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <rect width="48" height="48" rx="13" fill="#174d41" />
        <path
          d="M12 34 22 14h11l-5 10h-8m3 2-4 8"
          fill="none"
          stroke="#edefa1"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      Pathly<span>.</span>
    </Link>
  );
}
