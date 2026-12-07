import type { Timing } from "./playback";

export interface Preferences {
  layout: "stacked" | "side";
  wpm: number;
  wordSize: number;
  alignment: "orp" | "centered";
  timing: Timing;
  follow: boolean;
  selectionMode: "sentence" | "paragraph";
}
export const defaults: Preferences = {
  layout: "stacked", wpm: 300, wordSize: 78, alignment: "orp", timing: "fixed", follow: true,
  selectionMode: "sentence",
};
export const paceOptions = [60, 120, 180, 240, 300, 360, 420, 480, 600, 750, 900];

export function stepPace(wpm: number, direction: number) {
  return (direction > 0 ? paceOptions.find(pace => pace > wpm) :
    paceOptions.findLast(pace => pace < wpm)) ?? wpm;
}

export function localPreferences(): Preferences {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem("rsvp-preferences") ?? "{}") };
  } catch {
    return defaults;
  }
}
