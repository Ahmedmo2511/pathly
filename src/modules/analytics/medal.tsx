import type { LucideIcon } from "lucide-react";
import { type Locale, words } from "@/shared/locale";
export function Medal({
  icon: Icon,
  lang,
  title,
  description,
  value,
  goal,
}: {
  icon: LucideIcon;
  lang: Locale;
  title: string;
  description: string;
  value: number;
  goal: number;
}) {
  return (
    <article className="panel medal" data-locked={value < goal}>
      <span className="mark">
        <Icon size={38} />
      </span>
      <h2>{title}</h2>
      <p>{description}</p>
      <progress value={Math.min(goal, value)} max={goal} aria-label={title} />
      <small>
        {value >= goal
          ? words(lang, "مكتسبة", "Unlocked")
          : words(lang, "مقفلة", "Locked")}{" "}
        · {Math.min(value, goal)} / {goal}
      </small>
    </article>
  );
}
