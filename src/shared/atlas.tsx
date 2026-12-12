import { Compass, Route } from "lucide-react";
import { type Locale, words } from "./locale";
// Closed contour lines share a terrain profile so neighboring elevations stay aligned.
function contour(cx: number, cy: number, radius: number, tilt: number) {
  const points: string[] = [];
  for (let i = 0; i < 100; i++) {
    const a = (i * Math.PI) / 50;
    const r =
      radius *
      (1 +
        0.14 * Math.sin(3 * a + tilt) +
        0.07 * Math.cos(5 * a + 0.4) +
        0.05 * Math.sin(2 * a + radius / 140));
    const x = cx + r * Math.cos(a) * 1.23 + r * Math.sin(a) * 0.36,
      y = cy + r * Math.sin(a) * 0.72;
    points.push((i === 0 ? "M" : "L") + x.toFixed(1) + " " + y.toFixed(1));
  }
  return points.join(" ") + "Z";
}
export function Atlas({ lang }: { lang: Locale }) {
  const t = (ar: string, en: string) => words(lang, ar, en);
  return (
    <aside className="atlas">
      <div className="atlas-top">
        <span>
          <Route size={16} />
          {t("خريطة التعلّم", "Learning roadmap")}
        </span>
        <Compass size={26} strokeWidth={1.25} />
      </div>
      <svg
        className="terrain"
        viewBox="0 0 560 380"
        role="img"
        aria-label={t(
          "المسار من فهم الجداول إلى استرجاع البيانات",
          "Route from relational tables to retrieving data",
        )}
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <pattern
            id="grid"
            width="34"
            height="34"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M34 0H0V34"
              fill="none"
              stroke="#b5c7a4"
              strokeOpacity=".16"
            />
          </pattern>
        </defs>
        <rect width="560" height="380" fill="url(#grid)" />
        {[
          [120, 45, 1],
          [455, 315, 2.2],
          [-80, 380, 0.3],
        ].map(([x, y, k]) => (
          <g key={x} fill="none" stroke="#a6bf92" strokeOpacity=".42">
            {Array.from({ length: 22 }, (_, i) => (
              <path
                key={i}
                d={contour(x, y, 9 + i * 8, k)}
                strokeWidth={i % 5 === 0 ? 1.35 : 0.65}
              />
            ))}
          </g>
        ))}
        <path
          d="M74 284C136 289 133 231 172 231S207 258 253 196S305 163 338 139S389 86 470 80"
          fill="none"
          stroke="#123d34"
          strokeWidth="8"
        />
        <path
          d="M74 284C136 289 133 231 172 231S207 258 253 196S305 163 338 139S389 86 470 80"
          fill="none"
          stroke="#e8ed9b"
          strokeWidth="3.5"
          strokeDasharray="8 5"
          strokeLinecap="round"
        />
        {[
          [74, 284],
          [253, 196],
          [470, 80],
        ].map(([cx, cy], i) => (
          <g key={cx}>
            <circle
              cx={cx}
              cy={cy}
              r="15"
              fill="#e8ed9b"
              stroke="#264f46"
              strokeWidth="4"
            />
            <text
              x={cx}
              y={cy + 4}
              textAnchor="middle"
              direction="ltr"
              fontSize="10"
              fontWeight="700"
              fill="#164638"
            >
              0{i + 1}
            </text>
          </g>
        ))}
      </svg>
      <div className="atlas-bottom">
        <p className="atlas-index" dir="ltr">
          DE / 01
        </p>
        <h2>{t("هندسة البيانات", "Data Engineering")}</h2>
        <p>
          {t(
            "من فهم الجداول إلى كتابة أول استعلام.",
            "From understanding tables to writing your first query.",
          )}
        </p>
        <div className="atlas-legend">
          <span className="dot" />
          {t("٣ مهارات مترابطة", "3 connected skills")}
          <i />
          {t("دروس باللغة العربية", "Arabic lessons")}
        </div>
      </div>
    </aside>
  );
}
