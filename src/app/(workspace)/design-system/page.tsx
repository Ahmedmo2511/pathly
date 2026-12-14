import { notFound } from "next/navigation";
import { Brand } from "@/shared/brand";
import {
  Award,
  Download,
  Timer,
  Users,
  CheckCircle,
  CalendarDays,
  GraduationCap,
} from "lucide-react";
import { Bars, Ring } from "@/modules/analytics/visuals";
import { Medal } from "@/modules/analytics/medal";
import { FocusTimer } from "@/modules/focus/focus-timer";
import { Examples } from "./examples";
import "./guide.css";
export default function DesignSystem() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <div className="stack guide">
      <h1>Design system</h1>
      <p className="intro">
        Development preview. The header changes the theme for the whole
        workspace. Chart and badge values below are examples. The workspace
        timer is live.
      </p>
      <section className="panel stack">
        <Brand />
        <h2>Brand files</h2>
        <div className="detail-actions">
          {[
            "logo-light",
            "logo-dark",
            "logo-symbol",
            "logo-white",
            "logo-purple",
            "logo-navy",
            "app-icon",
            "favicon",
            "splash",
            "social-preview",
          ].map((name) => (
            <a
              className="secondary"
              key={name}
              href={"/brand/" + name + ".svg"}
              download
            >
              <Download size={16} />
              {name}
            </a>
          ))}
        </div>
        <a className="card-link" href="/brand/social-preview.png" download>
          Download social preview
        </a>
      </section>
      <section className="panel stack">
        <h2>Color & type</h2>
        <div className="swatches">
          {[50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((n) => (
            <div key={n}>
              <i style={{ background: "var(--purple-" + n + ")" }} />
              {n}
            </div>
          ))}
        </div>
        <h1>Focus better. Achieve more.</h1>
        <h2>Section heading</h2>
        <h3>Card title</h3>
        <p>
          DM Sans · <span lang="ar">تجربة تعلم هادئة</span>
        </p>
        <small>12–14 px for secondary information</small>
        <div className="detail-actions">
          <Timer />
          <Users />
          <CheckCircle />
          <CalendarDays />
          <GraduationCap />
        </div>
        <h3>Spacing, corners & shadows</h3>
        <div className="detail-actions">
          {[4, 8, 12, 16, 20, 24, 28, 32].map((n) => (
            <span
              key={n}
              style={{
                padding: n,
                borderRadius: n,
                background: "var(--surface)",
                boxShadow:
                  n < 12
                    ? "var(--shadow-sm)"
                    : n < 24
                      ? "var(--shadow-md)"
                      : "var(--shadow-lg)",
              }}
            >
              {n}
            </span>
          ))}
        </div>
      </section>
      <Examples />
      <FocusTimer lang="en" variant="hero" />
      <div className="achievements">
        <Medal
          lang="en"
          icon={Award}
          title="First step"
          value={1}
          goal={1}
          description="Complete your first session"
        />
        <section className="panel stack">
          <h2>Focus time</h2>
          <Ring percent={68} />
          <Bars
            lang="en"
            goal={3600}
            days={[30, 20, 0, 55, 10, 24, 45].map((n, i) => ({
              date: "2026-12-0" + (i + 1),
              focusSeconds: n * 60,
            }))}
          />
        </section>
        <section className="panel room-card">
          <div className="room-art" />
          <h2>Quiet study</h2>
          <div className="room-card-stats">
            <span>12 / 50</span>
            <span className="studying-pill">3 focusing</span>
          </div>
        </section>
      </div>
    </div>
  );
}
