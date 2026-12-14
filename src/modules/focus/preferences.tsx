"use client";
import { useRef, useEffect, useState } from "react";
import { Headphones, VolumeX } from "lucide-react";
import { usePreference } from "@/shared/preference";
import { type Locale, words } from "@/shared/locale";
import { useFocus, type FocusPreset } from "./focus-provider";
import { PRESETS } from "./rules";
export function FocusOptions({ lang }: { lang: Locale }) {
  const { preset, setPreset } = useFocus();
  const [interval, changeInterval] = usePreference("interval", "4");
  const [scene, changeScene] = usePreference("scene", "lake");
  const [short, setShort] = usePreference("short", "5"),
    [long, setLong] = usePreference("long", "15");
  const t = (ar: string, en: string) => words(lang, ar, en);
  return (
    <div className="fields">
      <label>
        {t("مدة الجلسة", "Session length")}
        <select
          value={preset}
          onChange={(e) => setPreset(e.target.value as FocusPreset)}
        >
          {PRESETS.map((n) => (
            <option key={n} value={n}>
              {n} {t("دقيقة", "min")}
            </option>
          ))}
          {!PRESETS.some((n) => String(n) === preset) && preset !== "free" && (
            <option value={preset}>
              {preset} {t("دقيقة", "min")}
            </option>
          )}
          <option value="free">{t("مؤقّت تصاعدي", "Stopwatch")}</option>
        </select>
      </label>
      <form
        className="split"
        onSubmit={(e) => {
          e.preventDefault();
          setPreset(
            String(
              Number(new FormData(e.currentTarget).get("minutes")),
            ) as FocusPreset,
          );
        }}
      >
        <label>
          {t("دقائق مخصصة", "Custom minutes")}
          <input
            name="minutes"
            type="number"
            required
            min={5}
            max={240}
            defaultValue={preset === "free" ? 25 : preset}
          />
        </label>
        <button className="secondary">{t("تطبيق", "Apply")}</button>
      </form>
      <div className="split">
        {[short, long].map((value, i) => (
          <label key={i}>
            {i
              ? t("استراحة طويلة", "Long break")
              : t("استراحة قصيرة", "Short break")}
            <select
              value={value}
              onChange={(e) => (i ? setLong : setShort)(e.target.value)}
            >
              {[1, 3, 5, 10, 15, 20, 25, 30].map((n) => (
                <option value={n} key={n}>
                  {n} {t("دقيقة", "min")}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <label>
        {t("جلسات قبل الاستراحة الطويلة", "Sessions before a long break")}
        <select
          value={interval}
          onChange={(e) => changeInterval(e.target.value)}
        >
          {[2, 3, 4, 5, 6, 8].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <label>
        {t("المشهد", "Environment")}
        <select value={scene} onChange={(e) => changeScene(e.target.value)}>
          <option value="lake">{t("بحيرة الشروق", "Sunrise lake")}</option>
          <option value="library">{t("مكتبة هادئة", "Quiet library")}</option>
          <option value="night">{t("ليلة هادئة", "Night sky")}</option>
          <option value="plain">{t("بسيط", "Minimal")}</option>
        </select>
      </label>
    </div>
  );
}
export function Ambience({ lang }: { lang: Locale }) {
  const [sound, choose] = usePreference("sound", "rain"),
    [volume, adjust] = usePreference("volume", "25");
  const audio = useRef<{
    ctx: AudioContext;
    gain: GainNode;
    filter: BiquadFilterNode;
  } | null>(null);
  const [playing, setPlaying] = useState(false);
  const t = (ar: string, en: string) => words(lang, ar, en);
  useEffect(
    () => () => {
      void audio.current?.ctx.close();
    },
    [],
  );
  useEffect(() => {
    if (audio.current) {
      audio.current.gain.gain.setTargetAtTime(
        Number(volume) / 320,
        audio.current.ctx.currentTime,
        0.04,
      );
      audio.current.filter.frequency.value =
        sound === "rain" ? 950 : sound === "wind" ? 300 : 18000;
    }
  }, [volume, sound, playing]);
  function play() {
    if (playing) {
      void audio.current?.ctx.suspend();
      setPlaying(false);
      return;
    }
    if (!audio.current) {
      const ctx = new AudioContext(),
        gain = ctx.createGain(),
        filter = ctx.createBiquadFilter(),
        source = ctx.createBufferSource();
      gain.gain.value = 0;
      const buffer = ctx.createBuffer(1, ctx.sampleRate * 5, ctx.sampleRate),
        data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      source.buffer = buffer;
      source.loop = true;
      source.connect(filter).connect(gain).connect(ctx.destination);
      source.start();
      audio.current = { ctx, gain, filter };
    }
    void audio.current.ctx.resume();
    setPlaying(true);
  }
  return (
    <div className="ambience">
      <button type="button" className="secondary" onClick={play}>
        {playing ? <VolumeX size={17} /> : <Headphones size={17} />}
        {playing ? t("كتم", "Mute") : t("استماع", "Play sound")}
      </button>
      <select
        aria-label={t("الصوت", "Sound")}
        value={sound}
        onChange={(e) => choose(e.target.value)}
      >
        <option value="rain">{t("مطر", "Soft rain")}</option>
        <option value="wind">{t("رياح", "Wind")}</option>
        <option value="white">{t("ضوضاء بيضاء", "White noise")}</option>
      </select>
      <input
        aria-label={t("مستوى الصوت", "Volume")}
        type="range"
        value={volume}
        onChange={(e) => adjust(e.target.value)}
      />
    </div>
  );
}
