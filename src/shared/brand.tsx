import Link from "next/link";

export function Brand() {
  return (
    <Link href="/" aria-label="Focuzzz" className="brand" dir="ltr">
      <span className="symbol" aria-hidden="true" />
      <span className="wordmark">
        Focu<span>zzz</span>
      </span>
    </Link>
  );
}
