import { describe, expect, it } from "vitest";
import { createPlayer, planDurations, tokenize } from "./playback";
import type { FrameClock, PlaybackFrame } from "./playback";
import { position, resolves } from "./positions";

describe("playback", () => {
  it("keeps UTF-16 offsets, internal hyphens and grapheme pivots", () => {
    const text = "🙂 “e\u0301-dash,” 3.14.\r\n\r\nЧтение работает.";
    const words = tokenize(text, "ru");
    expect(words.map(word => word.text)).toEqual(["🙂 “é-dash,”", "3.14.", "Чтение", "работает."]);
    expect(words[1].pivot).toBe("1");
    expect(words[2].pivot).toBe("е");
    expect(words[2].start).toBe(text.indexOf("Чтение"));
    expect(tokenize("e\u0301!")[0].pivot).toBe("é");
    expect(words[1].boundary).toBe("paragraph");
  });

  it("keeps the requested average in adaptive mode", () => {
    expect(planDurations(tokenize("Read this."), 240, "adaptive")).toEqual([
      expect.closeTo(161.29, 2), expect.closeTo(338.71, 2),
    ]);
  });

  it("keeps pause remainder and advances only one beat after a stall", () => {
    let time = 0;
    let next: (() => void) | undefined;
    const clock: FrameClock = {
      now: () => time,
      request: callback => { next = callback; return 1; },
      cancel: () => { next = undefined; },
    };
    let frame: PlaybackFrame | undefined;
    const engine = createPlayer([100, 100, 100], value => { frame = value; }, clock);
    engine.play();
    time = 60;
    engine.pause();
    time = 1000;
    engine.play();
    time = 1039;
    next?.();
    expect(frame?.index).toBe(0);
    time = 1400;
    next?.();
    expect(frame?.index).toBe(1);
    time = 1479;
    next?.();
    expect(frame?.index).toBe(1);
    time = 1480;
    next?.();
    expect(frame?.index).toBe(2);
  });
});

it("resolves repeated text by unit, hash and mapping version", () => {
  const units = [{ text: "Repeat." }, { text: "Repeat." }];
  const value = position("hash", { unit: 1, offset: 0 });
  expect(resolves(value, "hash", units)).toBe(true);
  expect(resolves(value, "other", units)).toBe(false);
  expect(resolves({ ...value, mappingVersion: 2 }, "hash", units)).toBe(false);
});
