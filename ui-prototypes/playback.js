// Browser build of the reference engine in RSVP-ORP.md.
(() => {
  const letterOrNumber = /[\p{L}\p{N}]/u;
  const internalHyphen = /^[-\u2010\u2011]$/u;
  function gapCut(text, from, to) {
      const tail = /\s(\S*)$/u.exec(text.slice(from, to));
      return tail ? to - tail[1].length : to;
  }
  function tokenize(text, locale = "en") {
      const words = new Intl.Segmenter(locale, {
          granularity: "word"
      });
      const sentences = new Intl.Segmenter(locale, {
          granularity: "sentence"
      });
      const graphemes = new Intl.Segmenter(locale, {
          granularity: "grapheme"
      });
      const tokens = [];
      const parts = text.split(/(\r?\n(?:[ \t]*\r?\n)+)/u);
      let paragraphOffset = 0;
      for(let part = 0; part < parts.length; part++){
          const paragraph = parts[part];
          const offset = paragraphOffset;
          paragraphOffset += paragraph.length;
          if (part % 2 === 1 || !paragraph.trim()) continue;
          const cores = [];
          for (const word of words.segment(paragraph)){
              if (!word.isWordLike || !letterOrNumber.test(word.segment)) continue;
              const end = word.index + word.segment.length;
              const previous = cores.at(-1);
              if (previous && internalHyphen.test(paragraph.slice(previous.end, word.index))) {
                  previous.end = end;
              } else {
                  cores.push({
                      start: word.index,
                      end
                  });
              }
          }
          const sentenceEnds = Array.from(sentences.segment(paragraph), ({ index, segment })=>index + segment.length);
          let sentence = 0;
          let rawStart = 0;
          for(let i = 0; i < cores.length; i++){
              const core = cores[i];
              const next = cores[i + 1];
              const rawEnd = next ? gapCut(paragraph, core.end, next.start) : paragraph.length;
              const raw = paragraph.slice(rawStart, rawEnd);
              const start = rawStart + raw.length - raw.trimStart().length;
              const end = rawStart + raw.trimEnd().length;
              rawStart = rawEnd;
              while(sentence < sentenceEnds.length - 1 && core.start >= sentenceEnds[sentence]){
                  sentence++;
              }
              let boundary = "none";
              if (!next) {
                  boundary = "paragraph";
              } else if (next.start >= sentenceEnds[sentence]) {
                  boundary = "sentence";
              } else if (/[,;:–—]/u.test(paragraph.slice(core.end, end))) {
                  boundary = "minor";
              }
              const coreText = paragraph.slice(core.start, core.end);
              const candidates = Array.from(graphemes.segment(coreText)).filter(({ segment })=>letterOrNumber.test(segment));
              const chosen = candidates[Math.floor(0.35 * candidates.length)];
              const pivotStart = core.start + chosen.index;
              const pivotEnd = pivotStart + chosen.segment.length;
              const prefix = paragraph.slice(start, pivotStart).replace(/\s+/gu, " ");
              const suffix = paragraph.slice(pivotEnd, end).replace(/\s+/gu, " ");
              tokens.push({
                  start: offset + start,
                  end: offset + end,
                  text: prefix + chosen.segment + suffix,
                  length: candidates.length,
                  boundary,
                  prefix,
                  pivot: chosen.segment,
                  suffix
              });
          }
      }
      return tokens;
  }
  const boundaryBonus = {
      none: 0,
      minor: 0.25,
      sentence: 0.7,
      paragraph: 1.1
  };
  function planDurations(tokens, wpm, timing) {
      if (!Number.isFinite(wpm) || wpm < 60 || wpm > 900) {
          throw new RangeError("Enter a pace between 60 and 900 WPM.");
      }
      if (!tokens.length) return [];
      const baseMs = 60_000 / wpm;
      if (timing === "fixed") return tokens.map(()=>baseMs);
      const weights = tokens.map(({ length, boundary })=>{
          const lengthBonus = 0.07 * Math.min(6, Math.max(0, length - 6));
          return 1 + lengthBonus + boundaryBonus[boundary];
      });
      const mean = weights.reduce((sum, weight)=>sum + weight, 0) / weights.length;
      return weights.map((weight)=>baseMs * weight / mean);
  }
  const browserClock = {
      now: ()=>performance.now(),
      request: (callback)=>requestAnimationFrame(callback),
      cancel: (id)=>cancelAnimationFrame(id)
  };
  function createPlayer(durations, render, clock = browserClock) {
      const times = [
          ...durations
      ];
      if (times.some((ms)=>!Number.isFinite(ms) || ms <= 0)) {
          throw new RangeError("Every dwell time must be a positive finite number.");
      }
      let index = times.length ? 0 : -1;
      let state = times.length ? "ready" : "empty";
      let remaining = times[0] ?? 0;
      let deadline = 0;
      let pending = null;
      function show() {
          render({
              state,
              index
          });
      }
      function cancelFrame() {
          if (pending !== null) clock.cancel(pending);
          pending = null;
      }
      function tick() {
          pending = null;
          if (state !== "playing") return;
          if (clock.now() >= deadline) {
              if (index === times.length - 1) {
                  state = "finished";
                  show();
                  return;
              }
              index++;
              const dwell = times[index];
              show();
              deadline = Math.max(deadline + dwell, clock.now() + 0.8 * dwell);
          }
          pending = clock.request(tick);
      }
      function play() {
          if (state === "playing" || state === "empty") return;
          if (state === "finished") {
              index = 0;
              remaining = times[0];
          }
          state = "playing";
          show();
          deadline = clock.now() + remaining;
          pending = clock.request(tick);
      }
      function pause() {
          if (state !== "playing") return;
          remaining = Math.max(0, deadline - clock.now());
          cancelFrame();
          state = "paused";
          show();
      }
      function seek(target) {
          if (!times.length || !Number.isInteger(target)) return;
          cancelFrame();
          index = Math.max(0, Math.min(target, times.length - 1));
          remaining = times[index];
          state = "paused";
          show();
      }
      show();
      return {
          play,
          pause,
          seek
      };
  }
  globalThis.rsvpPlayback = { tokenize, planDurations, createPlayer };
})();
