import type { ScreenLayout, ScreenTheme } from "./types";

/** Ready colour sets for the waiting-room screen. The first is the default (mirrors DEFAULT_THEME in the API). */
export const THEMES: Array<{ id: string; name: string; theme: ScreenTheme }> = [
  { id: "green", name: "Clinic green", theme: { panel: "#0d3f34", accent: "#1d8a6e", bg: "#ffffff", ink: "#15241f" } },
  { id: "ocean", name: "Ocean blue", theme: { panel: "#0b3a5b", accent: "#1f7ac2", bg: "#ffffff", ink: "#13212e" } },
  { id: "night", name: "Night", theme: { panel: "#0f172a", accent: "#d97706", bg: "#1e293b", ink: "#f8fafc" } },
  { id: "warm", name: "Warm", theme: { panel: "#5a2d0c", accent: "#c2620a", bg: "#fffaf3", ink: "#2b1a0e" } },
];

export const DEFAULT_THEME = THEMES[0].theme;

export const sameTheme = (a: ScreenTheme, b: ScreenTheme) => a.panel === b.panel && a.accent === b.accent && a.bg === b.bg && a.ink === b.ink;

export const LAYOUTS: Array<{ id: ScreenLayout; name: string; hint: string }> = [
  { id: "doctor-left", name: "Doctor and queue", hint: "Doctor card on the left, queue on the right" },
  { id: "doctor-right", name: "Queue and doctor", hint: "Queue on the left, doctor card on the right" },
  { id: "slides", name: "Queue and slides", hint: "Health tips or services beside the queue" },
  { id: "queue", name: "Queue only", hint: "The largest numbers" },
];
