# RSVP and ORP for a speed-reading project

Start with a browser-based reader in **TypeScript, HTML, and CSS**, using **Vite** for development and builds. Offer a normal-text view and two playback modes that share the same word sequence and timing: centered RSVP and RSVP with an ORP anchor. This gives you a way to test whether fixed-position playback helps a reader finish a passage faster at comparable comprehension.

## 1. How the methods work

### Rapid serial visual presentation (RSVP)

RSVP presents items at one location in rapid succession. In a one-word reader, the application displays a word, holds it for a scheduled duration, and replaces it with the next word. The simplest layout centers each word’s full display width. RSVP can also present phrases, but a one-word unit gives a clear baseline and makes the configured words per minute (WPM) easy to interpret. [Rayner et al., reading and speed-reading review](https://doi.org/10.1177/1529100615623267)

In ordinary reading, the eyes alternate between brief fixations and rapid movements called *saccades*. Readers can preview upcoming text in peripheral vision near the point of fixation, glance back at earlier words, and spend extra time on difficult passages. Fixed-position RSVP reduces the need to scan across a line. It also hands control of each exposure to the player and removes the surrounding text from view during playback. In a trailing-mask experiment designed to isolate rereading, preventing regressions reduced comprehension. Provide pause, backward navigation, and access to the full passage. [Rayner et al.](https://doi.org/10.1177/1529100615623267) · [Schotter, Tran, and Rayner, regression experiment](https://doi.org/10.1177/0956797614531148)

### Optimal recognition point (ORP)

ORP is a within-word alignment rule used with RSVP. Choose a character cluster in each word and place its center on a fixed screen coordinate. For example, if the chosen letter in **reading** is **a** and the chosen letter in **text** is **e**, both letters occupy the same horizontal position during playback. The rest of each word extends to either side. A highlight can make the anchor visible. The sequence and exposure times can be identical to centered RSVP.

The related research term is *optimal viewing position* (OVP), a fixation location associated with better word recognition or fewer refixations in a given experiment. It is distinct from the *preferred viewing location*, where the eyes tend to land during natural reading. In Vitu, O’Regan, and Mittau’s experiment, the optimal landing position was near the center for isolated words and shifted left in continuous text. That result motivates trying an early-middle anchor for left-to-right text. The 35% position in this guide is an engineering heuristic. Commercial descriptions such as Spritz’s use the term *optimal recognition position* for the fixed-anchor technique. [Vitu, O’Regan, and Mittau, optimal landing position experiment](https://link.springer.com/article/10.3758/BF03203111) · [Spritz patent publication, fixed display location and ORP](https://patents.google.com/patent/US20140016867A1/en)

### What a faster display can achieve

- **Presentation rate is under software control.** For context, Brysbaert estimated average adult silent English reading at 238 WPM for nonfiction and 260 WPM for fiction. These are population averages. A useful baseline is the same reader’s normal rate on comparable passages. [Brysbaert, 2019 meta-analysis](https://doi.org/10.1016/j.jml.2019.104047)
- **Comprehension depends on the task, text, and pace.** Benedetto and colleagues found poorer literal comprehension and greater task load with Spritz under their study conditions. Kosch and colleagues compared centered playback, ORP alignment, and colored ORP alignment. Their experiment detected no significant comprehension effect from alignment, while higher rates came with comprehension and workload costs. Treat the ORP mode as a design to evaluate. [Benedetto et al., 2015](https://doi.org/10.1016/j.chb.2014.12.043) · [Kosch et al., 2020](https://hcistudio.org/publication/kosch2020one/kosch2020one.pdf)
- **Timing at phrase and sentence boundaries can matter.** In Masson’s experiments, inserting brief pauses between sentences improved comprehension in rapid sequential reading under the tested conditions. The adaptive timing below extends the current word’s dwell at boundaries. Its specific weights are tunable defaults. [Masson, 1983](https://link.springer.com/article/10.3758/BF03196973)

## 2. Algorithms

```text
Original passage → word and sentence boundaries → display tokens
                                              → pivot and timing plan
                                              → playback clock → centered or ORP view
```

### 2.1 Prepare display tokens

1. Split LF or CRLF text at blank lines to preserve paragraph boundaries. Keep the original passage in the input and record each token’s start and exclusive end as UTF-16 offsets into it.
2. Use `Intl.Segmenter` at word and sentence granularity with the passage language. One word-like span containing a letter or number becomes one playback unit. Join spans connected by a single internal hyphen, including the common Unicode hyphen and nonbreaking hyphen. Apostrophes and numbers follow the runtime’s word boundaries.
3. Attach surrounding punctuation to nearby words. Between two word cores, split the gap after its final whitespace. The suffix adjacent to the next core goes with that core. With no whitespace, the gap goes with the preceding core. Thus `Hello, “world!”` becomes `Hello,` and `“world!”`, and `one — two` becomes `one —` and `two`. Fold repeated whitespace within a displayed token to a single space. Punctuation and emoji do not create extra beats. A paragraph with no words stays available in the source view.
4. Mark each beat as a paragraph end, sentence end, minor boundary (trailing comma, semicolon, colon, or en/em dash), or ordinary continuation, in that order. This applies one boundary weight per beat. ICU sentence boundaries can vary for abbreviations and unusual punctuation, so check representative passages in the languages you ship.

Word segments, grapheme clusters, and sentence boundaries serve different purposes. For instance, `e` plus a combining acute accent occupies two UTF-16 code units, but the player highlights it as one cluster. `Intl.Segmenter` provides locale-sensitive boundaries and exposes offsets compatible with JavaScript string slicing. [ECMA-402, Segmenter](https://402.ecma-international.org/13.0/#segmenter-objects) · [Unicode Standard Annex #29](https://www.unicode.org/reports/tr29/)

### 2.2 Select and align an ORP

1. Segment the word core into grapheme clusters. Keep clusters containing a Unicode letter or number as anchor candidates. Exclude quotes, hyphens, apostrophes, decimal points, and emoji from the candidate count.
2. For `n ≥ 1` candidates, choose the zero-based index **`floor(0.35 × n)`**. Use the chosen cluster’s original position to split the display token into prefix, pivot, and suffix. Keep the punctuation in the displayed pieces.
3. Put the pivot in the middle column of a three-column layout. Give the two outer columns equal widths, align the prefix to the end of the left column, and align the suffix to the start of the right column. The middle column grows with the pivot’s own width, so its center stays fixed even with a proportional font. In centered RSVP, center the whole token. If an unusually wide token cannot fit around the ORP, the demo uses wrapped, centered text for that beat.

| Display token | Candidate count | Index (zero-based) | Prefix · pivot · suffix |
| --- | ---: | ---: | --- |
| `I` | 1 | 0 | `∅ · I · ∅` |
| `text` | 4 | 1 | `t · e · xt` |
| `“reading,”` | 7 | 2 | `“re · a · ding,”` |
| `3.14` | 3 | 1 | `3. · 1 · 4` |
| `чтение` | 6 | 2 | `чт · е · ние` |

A length-bucket lookup is another simple ORP algorithm. Start with one rule so it is easy to compare against centered RSVP. An advanced experiment could compare character position, proportional distance along the word’s pixel width, or a position chosen from language-specific recognition data. The implementation targets English and Russian left-to-right prose. Scripts with right-to-left order or joining across the pivot need layout and shaping tests before adopting this split-span rendering.

### 2.3 Calculate dwell times

For a target rate of `W` WPM, a beat in **fixed timing** lasts `baseMs = 60,000 / W`. At 240 WPM, each beat is 250 ms. At 400 WPM, it is 150 ms. The demo starts at 240 WPM and accepts 60–900 WPM as a control range.

For **adaptive timing**, assign each token a weight, then normalize the weights over the loaded passage:

```text
lengthBonus = 0.07 × min(6, max(0, candidateCount − 6))
boundaryBonus = 0.00 (ordinary), 0.25 (minor), 0.70 (sentence), 1.10 (paragraph)
weight[i] = 1 + lengthBonus[i] + boundaryBonus[i]
dwellMs[i] = baseMs × weight[i] / mean(weight)
plannedWpm = 60,000 × tokenCount / sum(dwellMs)
```

At 240 WPM, the two beats in `Read this.` have weights 1.00 and 2.10, since the last beat ends a paragraph. The planned dwell times are about 161 ms and 339 ms. Their sum is 500 ms. Normalization preserves the requested passage-wide rate and gives lighter beats a smaller share. If a later design needs a minimum scheduled exposure, enforce a floor and recompute the resulting WPM. To treat the selected rate as the baseline for ordinary words, omit normalization and show that longer pauses lower the planned average.

### 2.4 Schedule playback

- Start at the current token and record its deadline using `performance.now()`. On each animation frame, check the deadline and advance by at most one token. Set the next deadline to the later of the previous deadline plus the next dwell and the current time plus 80% of the next dwell. This absorbs small delays while preventing a stall from causing a burst of near-instant words. The 80% floor is a scheduling choice.
- Pause by canceling the pending animation frame and storing the remaining dwell. Resume the same token from that remainder. Stepping pauses the player and assigns the destination token its full dwell. Once the last beat completes, keep the last token visible and offer replay.
- Pause when the tab becomes hidden and require an explicit resume. Browser refresh intervals and main-thread stalls affect the realized exposure. If you instrument playback, record active elapsed time and stage transitions and report effective presentation WPM separately from the setting. For an uninterrupted run, use `60,000 × completed beats / active elapsed milliseconds`. For end-to-end evaluation, use unique passage words over wall-clock time, including pauses and rereads. [HTML standard, animation frames](https://html.spec.whatwg.org/multipage/imagebitmap-and-animations.html#animation-frames) · [HTML standard, page visibility](https://html.spec.whatwg.org/multipage/interaction.html#page-visibility) · [W3C High Resolution Time](https://www.w3.org/TR/hr-time-3/)

Preprocessing scans the text and stores one token and one duration per playback beat. Playback does constant work in the scheduler per frame. The DOM renderer measures the current token when the word or viewport changes. A browser implementation can prepare one chapter at a time for very large documents.

## 3. Language and framework choice

| Stack | Use it when | Trade-off for this project |
| --- | --- | --- |
| **TypeScript + DOM + CSS + Vite** | Start with a shareable reader on desktop and mobile browsers. | The browser supplies text segmentation, rendering, and a frame scheduler. TypeScript checks the token and playback contracts. Vite provides the development server and static build. Browser layout and timing still need device testing. [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html) · [Vite guide](https://vite.dev/guide/) |
| **JavaScript + DOM + CSS** | Build a short-lived prototype that runs in a browser with no compiler step. | It uses the same browser APIs. As the playback states, timing modes, and UI integrations grow, TypeScript can catch mismatched data contracts at build time. [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html) |
| **TypeScript + React + Vite** | The project grows into a library with multiple screens, settings, and shared state. | React helps compose those screens. Reuse the same TypeScript engine and have the reader subscribe to word changes. [React Quick Start](https://react.dev/learn) |
| **TypeScript + Tauri** | You need an installable desktop reader or native file integration. | Reuse the web player in a system WebView. Packaging adds Rust tooling and a cross-platform WebView test matrix. [Tauri architecture](https://v2.tauri.app/concept/architecture/) |
| **Dart + Flutter** | Mobile app distribution and platform integration drive the design from the start. | Flutter provides its own widget and rendering layers. Port the core algorithms and verify equivalent segmentation and text geometry. [Flutter architecture](https://docs.flutter.dev/resources/architectural-overview) |

Use a static web app for the first version. Paste input, tokenization, and playback can all run locally in the browser. Keep the text pipeline and scheduler independent of the page so moving to React or a desktop shell leaves the reading algorithms reusable.

## 4. Runnable TypeScript reference implementation

From a directory where you want to create a standalone demo, scaffold Vite’s vanilla TypeScript template:

```sh
npm create vite@latest rsvp-demo -- --template vanilla-ts
cd rsvp-demo
npm install
```

Replace `index.html` and `src/main.ts`, and add `src/rsvp.ts` using the three blocks below. Run `npm run dev` and open the local URL Vite prints. Run `npm run build` to type-check and build the scaffold. In the demo, **Load text** applies the passage, language, timing, and pace. The view selector switches centered or ORP rendering immediately. You can paste a passage into the source field and leave it available for normal reading. [Vite scaffold instructions](https://vite.dev/guide/#scaffolding-your-first-vite-project)

### `src/rsvp.ts`

```typescript
export type Boundary = "none" | "minor" | "sentence" | "paragraph";
export type Timing = "fixed" | "adaptive";

export interface Token {
  start: number;
  end: number;
  text: string;
  length: number;
  boundary: Boundary;
  prefix: string;
  pivot: string;
  suffix: string;
}

const letterOrNumber = /[\p{L}\p{N}]/u;
const internalHyphen = /^[-\u2010\u2011]$/u;

function gapCut(text: string, from: number, to: number): number {
  const tail = /\s(\S*)$/u.exec(text.slice(from, to));
  return tail ? to - tail[1].length : to;
}

export function tokenize(text: string, locale = "en"): Token[] {
  const words = new Intl.Segmenter(locale, { granularity: "word" });
  const sentences = new Intl.Segmenter(locale, { granularity: "sentence" });
  const graphemes = new Intl.Segmenter(locale, { granularity: "grapheme" });
  const tokens: Token[] = [];
  const parts = text.split(/(\r?\n(?:[ \t]*\r?\n)+)/u);
  let paragraphOffset = 0;

  for (let part = 0; part < parts.length; part++) {
    const paragraph = parts[part];
    const offset = paragraphOffset;
    paragraphOffset += paragraph.length;
    if (part % 2 === 1 || !paragraph.trim()) continue;

    const cores: { start: number; end: number }[] = [];
    for (const word of words.segment(paragraph)) {
      if (!word.isWordLike || !letterOrNumber.test(word.segment)) continue;

      const end = word.index + word.segment.length;
      const previous = cores.at(-1);
      if (previous && internalHyphen.test(paragraph.slice(previous.end, word.index))) {
        previous.end = end;
      } else {
        cores.push({ start: word.index, end });
      }
    }

    const sentenceEnds = Array.from(
      sentences.segment(paragraph),
      ({ index, segment }) => index + segment.length,
    );
    let sentence = 0;
    let rawStart = 0;

    for (let i = 0; i < cores.length; i++) {
      const core = cores[i];
      const next = cores[i + 1];
      const rawEnd = next ? gapCut(paragraph, core.end, next.start) : paragraph.length;
      const raw = paragraph.slice(rawStart, rawEnd);
      const start = rawStart + raw.length - raw.trimStart().length;
      const end = rawStart + raw.trimEnd().length;
      rawStart = rawEnd;

      while (sentence < sentenceEnds.length - 1 && core.start >= sentenceEnds[sentence]) {
        sentence++;
      }

      let boundary: Boundary = "none";
      if (!next) {
        boundary = "paragraph";
      } else if (next.start >= sentenceEnds[sentence]) {
        boundary = "sentence";
      } else if (/[,;:–—]/u.test(paragraph.slice(core.end, end))) {
        boundary = "minor";
      }

      const coreText = paragraph.slice(core.start, core.end);
      const candidates = Array.from(graphemes.segment(coreText)).filter(
        ({ segment }) => letterOrNumber.test(segment),
      );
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
        suffix,
      });
    }
  }

  return tokens;
}

const boundaryBonus: Record<Boundary, number> = {
  none: 0,
  minor: 0.25,
  sentence: 0.7,
  paragraph: 1.1,
};

export function planDurations(
  tokens: readonly Token[],
  wpm: number,
  timing: Timing,
): number[] {
  if (!Number.isFinite(wpm) || wpm < 60 || wpm > 900) {
    throw new RangeError("Enter a pace between 60 and 900 WPM.");
  }
  if (!tokens.length) return [];

  const baseMs = 60_000 / wpm;
  if (timing === "fixed") return tokens.map(() => baseMs);

  const weights = tokens.map(({ length, boundary }) => {
    const lengthBonus = 0.07 * Math.min(6, Math.max(0, length - 6));
    return 1 + lengthBonus + boundaryBonus[boundary];
  });
  const mean = weights.reduce((sum, weight) => sum + weight, 0) / weights.length;
  return weights.map((weight) => (baseMs * weight) / mean);
}

export type PlaybackState = "empty" | "ready" | "playing" | "paused" | "finished";

export interface PlaybackFrame {
  state: PlaybackState;
  index: number;
}

export interface FrameClock {
  now(): number;
  request(callback: () => void): number;
  cancel(id: number): void;
}

const browserClock: FrameClock = {
  now: () => performance.now(),
  request: (callback) => requestAnimationFrame(callback),
  cancel: (id) => cancelAnimationFrame(id),
};

export function createPlayer(
  durations: readonly number[],
  render: (frame: PlaybackFrame) => void,
  clock: FrameClock = browserClock,
) {
  const times = [...durations];
  if (times.some((ms) => !Number.isFinite(ms) || ms <= 0)) {
    throw new RangeError("Every dwell time must be a positive finite number.");
  }

  let index = times.length ? 0 : -1;
  let state: PlaybackState = times.length ? "ready" : "empty";
  let remaining = times[0] ?? 0;
  let deadline = 0;
  let pending: number | null = null;

  function show() {
    render({ state, index });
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

  function seek(target: number) {
    if (!times.length || !Number.isInteger(target)) return;
    cancelFrame();
    index = Math.max(0, Math.min(target, times.length - 1));
    remaining = times[index];
    state = "paused";
    show();
  }

  show();
  return { play, pause, seek };
}
```

The playback callback receives index `-1` for empty input. It renders synchronously; keep playback commands in event handlers outside the callback. `FrameClock` lets a test advance time explicitly. The browser adapter supplies the actual animation frame API.

### `src/main.ts`

```typescript
import { createPlayer, planDurations, tokenize } from "./rsvp";
import type { PlaybackFrame, Token } from "./rsvp";

const source = document.querySelector<HTMLTextAreaElement>("#source")!;
const settings = document.querySelector<HTMLFormElement>("#settings")!;
const locale = document.querySelector<HTMLSelectElement>("#locale")!;
const timing = document.querySelector<HTMLSelectElement>("#timing")!;
const mode = document.querySelector<HTMLSelectElement>("#mode")!;
const wpm = document.querySelector<HTMLInputElement>("#wpm")!;
const stage = document.querySelector<HTMLElement>("#stage")!;
const position = document.querySelector<HTMLElement>("#position")!;
const status = document.querySelector<HTMLElement>("#status")!;
const play = document.querySelector<HTMLButtonElement>("#play")!;
const back = document.querySelector<HTMLButtonElement>("#back")!;
const next = document.querySelector<HTMLButtonElement>("#next")!;

const prefix = document.createElement("span");
const pivot = document.createElement("strong");
const suffix = document.createElement("span");

let tokens: Token[] = [];
let frame: PlaybackFrame = { state: "empty", index: -1 };

function drawWord() {
  const token = tokens[frame.index];
  if (!token || mode.value === "centered") {
    stage.classList.remove("anchored");
    stage.textContent = token?.text ?? "";
    return;
  }

  stage.classList.add("anchored");
  prefix.textContent = token.prefix;
  pivot.textContent = token.pivot;
  suffix.textContent = token.suffix;
  stage.replaceChildren(prefix, pivot, suffix);

  const viewport = stage.getBoundingClientRect();
  if (
    prefix.getBoundingClientRect().left < viewport.left ||
    suffix.getBoundingClientRect().right > viewport.right ||
    pivot.getBoundingClientRect().width > viewport.width
  ) {
    stage.classList.remove("anchored");
    stage.textContent = token.text;
  }
}

const messages = {
  empty: "Enter some words and load the passage.",
  ready: "Ready",
  playing: "Playing",
  paused: "Paused",
  finished: "Finished",
};

function draw(newFrame: PlaybackFrame) {
  frame = newFrame;
  drawWord();
  position.textContent = frame.index < 0 ? "" : `${frame.index + 1} / ${tokens.length}`;
  const message = messages[frame.state];
  if (status.textContent !== message) status.textContent = message;
  play.textContent = frame.state === "playing" ? "Pause" : frame.state === "finished" ? "Replay" : "Play";
  play.disabled = frame.state === "empty";
  back.disabled = frame.index <= 0;
  next.disabled = frame.index < 0 || frame.index >= tokens.length - 1;
}

let player = createPlayer([], draw);

settings.addEventListener("submit", (event) => {
  event.preventDefault();
  const newTokens = tokenize(source.value, locale.value);
  const newTimes = planDurations(newTokens, wpm.valueAsNumber, timing.value === "fixed" ? "fixed" : "adaptive");
  player.pause();
  tokens = newTokens;
  player = createPlayer(newTimes, draw);
});

play.addEventListener("click", () => {
  if (frame.state === "playing") player.pause();
  else if (!document.hidden) player.play();
});
back.addEventListener("click", () => player.seek(frame.index - 1));
next.addEventListener("click", () => player.seek(frame.index + 1));
mode.addEventListener("change", drawWord);

document.addEventListener("visibilitychange", () => {
  if (document.hidden) player.pause();
});

let stageWidth = stage.clientWidth;
new ResizeObserver(() => {
  if (stageWidth === stage.clientWidth) return;
  stageWidth = stage.clientWidth;
  drawWord();
}).observe(stage);

settings.requestSubmit();
```

### `index.html`

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>RSVP reading demo</title>
    <style>
      body { max-width: 48rem; margin: 2rem auto; padding: 0 1rem; font: 1rem system-ui, sans-serif; }
      form { display: grid; gap: 0.75rem; }
      textarea { box-sizing: border-box; width: 100%; min-height: 7rem; font: inherit; }
      form > div, .controls { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: center; }
      #wpm { width: 5rem; }
      #stage { margin: 1.25rem 0; min-height: 1.5em; line-height: 1.5; text-align: center;
               font-size: clamp(1.5rem, 5vw, 2.75rem); overflow-wrap: anywhere;
               font-kerning: none; font-variant-ligatures: none; }
      #stage.anchored { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
                        direction: ltr; white-space: pre; overflow-wrap: normal; }
      #stage.anchored > :first-child { justify-self: end; }
      #stage.anchored > :last-child { justify-self: start; }
      #stage strong { color: #a11a31; }
    </style>
  </head>
  <body>
    <main>
      <h1>RSVP reading demo</h1>
      <form id="settings">
        <label for="source">Source passage</label>
        <textarea id="source">Read this sentence at a comfortable pace. Try again with a different alignment.

Pause if you want to revisit a word.</textarea>
        <div>
          <label>Text language
            <select id="locale"><option value="en">English</option><option value="ru">Russian</option></select>
          </label>
          <label>Timing
            <select id="timing"><option value="fixed">Fixed</option><option value="adaptive">Adaptive</option></select>
          </label>
          <label>Pace (WPM) <input id="wpm" type="number" min="60" max="900" value="240" required></label>
          <button type="submit">Load text</button>
        </div>
      </form>

      <div id="stage" aria-hidden="true"></div>
      <div class="controls">
        <label>Alignment
          <select id="mode">
            <option value="centered">Centered RSVP</option>
            <option value="orp">RSVP with ORP</option>
          </select>
        </label>
        <button id="back">Previous word</button>
        <button id="play">Play</button>
        <button id="next">Next word</button>
        <span id="position"></span>
        <span id="status" role="status"></span>
      </div>
    </main>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
```

The full passage remains accessible in the source field. Screen readers receive playback status changes without an announcement on each beat. The playback example uses `textContent` so pasted markup is displayed as text.

## 5. Verify the implementation and measure results

### Implementation checks

For a quick core check, save the following block as `check.mjs` in the demo folder and run `node check.mjs` with Node.js 24 or later. It checks the actual tokenizer and timing module from the example. [Node.js TypeScript support](https://nodejs.org/learn/typescript/run-natively)

```javascript
import assert from "node:assert/strict";
import { planDurations, tokenize } from "./src/rsvp.ts";

const tokens = tokenize("Hello, “world!”\r\n\r\nae\u0301a");
assert.deepEqual(tokens.map((token) => token.text), ["Hello,", "“world!”", "ae\u0301a"]);
assert.deepEqual(tokens.map((token) => token.pivot), ["e", "o", "e\u0301"]);
assert.deepEqual(tokens.map((token) => token.boundary), ["minor", "paragraph", "paragraph"]);
assert.deepEqual(planDurations(tokens, 240, "fixed"), [250, 250, 250]);

const adaptive = planDurations(tokens, 240, "adaptive");
assert.ok(adaptive[1] > adaptive[0]);
assert.ok(Math.abs(adaptive.reduce((sum, ms) => sum + ms, 0) - 750) < 1e-9);
console.log("Tokenizer, ORP, and timing checks passed.");
```

| Check | Expected result |
| --- | --- |
| `Hello, “world!”` | Two beats. The quotes and punctuation stay visible, and the pivots are `e` and `o`. |
| `ae\u0301a` as a JavaScript string | One beat, three candidates, and the whole decomposed `é` as the pivot. |
| `re-enter 3.14` and `Привет, мир!` | Two beats in each example. The internal hyphen and decimal point stay visible, and the Cyrillic pivots follow the same rule. |
| `One, two. Three\r\n\r\nFour.` | Four beats with minor, sentence, paragraph, and paragraph boundaries. Token offsets still slice the original text. |
| Empty text or `…🙂` | Zero beats and disabled transport. |
| Fixed and adaptive plans at 240 WPM | Fixed beats are 250 ms. The adaptive sum is `250 × number of beats` to floating-point precision. |
| Pause partway through a beat, wait, resume | The index stays the same while paused. The next beat begins after the stored remainder. |
| Simulate a long frame delay | Exactly one word advances per callback. The next word receives at least 80% of its planned dwell before another can begin. |
| Finish, replay, seek, and hide the tab | Last beat stays visible at finish. Replay starts at the first beat. Seeking pauses. Hiding the page pauses an active run. |
| Compare ORP pivot bounds over successive words | The pivot center stays fixed for words that fit. Resizing to a narrow viewport puts oversized tokens in the wrapped centered view. |

### Reading-performance experiment

Compare normal reading, centered RSVP, and ORP-aligned RSVP with the same readers. Use passages of similar length and difficulty, assign different passages to each mode, and counterbalance the mode and passage order. To isolate alignment, use fixed timing at the same target WPM and give the pivot the same color and weight as adjacent letters. The demo highlights the ORP, so its default two modes test alignment and highlighting together. In a follow-up comparison, keep the alignment fixed and switch the timing rule.

Record end-to-end completion time, literal questions about stated details, inference questions about implied relationships, and a brief workload rating. Include pause and replay counts, and give each mode equivalent access to the full text where practical. Use separate matched passages for later retests to limit recall effects. The project’s speed goal is met when readers complete comparable passages faster while meeting the same comprehension criterion. A higher configured WPM by itself establishes only a faster presentation schedule. [Kosch et al., alignment and speed study](https://hcistudio.org/publication/kosch2020one/kosch2020one.pdf) · [Benedetto et al., literal and inferential comprehension measures](https://doi.org/10.1016/j.chb.2014.12.043)
