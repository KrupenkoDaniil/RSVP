import type { Book } from "./books/open";
import { createPlayer, planDurations, tokenize } from "./playback";
import type { PlaybackFrame, Token } from "./playback";
import { firstAtOrAfter, position, sentenceRanges } from "./positions";
import type { Location, Passage, ReadingPosition } from "./positions";
import type { Preferences } from "./preferences";

interface Prepared {
  words: Token[];
  sentences: Passage[];
  starts: number[];
}

const empty: Prepared = { words: [], sentences: [], starts: [] };
let sessions = 0;

export class ReaderSession {
  readonly instance = ++sessions;
  private observer = new Set<() => void>();
  private prepared = empty;
  private engine: ReturnType<typeof createPlayer> | undefined;
  private frame: PlaybackFrame = { index: -1, state: "empty" };
  private unit = 0;
  private selectedSentence = 0;
  private replacing = false;

  constructor(readonly book: Book, private preferences: Preferences, initial: Location = { unit: 0, offset: 0 }) {
    this.load(initial.unit, initial.offset, false);
  }

  subscribe = (notify: () => void) => {
    this.observer.add(notify);
    return () => { this.observer.delete(notify); };
  };

  getFrame = () => this.frame;
  getPlaying = () => this.frame.state === "playing";
  getSentence = () => `${this.unit}:${this.selectedSentence}`;
  get count() { return this.prepared.words.length; }
  get word() { return this.prepared.words[this.frame.index]; }
  get activeUnit() { return this.unit; }
  get sentence() { return this.prepared.sentences[this.selectedSentence]; }

  get current(): ReadingPosition | undefined {
    if (!this.word) return;
    const current = position(this.book.sha256, { unit: this.unit, offset: this.word.start });
    return this.book.format === "rsvp" ? { ...current, mappingVersion: 2 } : current;
  }

  private prepare(unit: number): Prepared {
    const source = this.book.units[unit];
    if (!source?.playable) return empty;
    const words: Token[] = [];
    const sentences: Passage[] = [];
    const starts: number[] = [];
    for (const block of source.playbackBlocks ?? source.blocks) {
      const first = words.length;
      for (const token of tokenize(block.text, this.book.locale)) {
        words.push({ ...token, coreStart: token.coreStart + block.start, start: token.start + block.start, end: token.end + block.start });
      }
      let start = first;
      for (const sentence of sentenceRanges(block, this.book.locale)) {
        while (start < words.length && words[start].end <= sentence.start) start++;
        if (start < words.length && words[start].start < sentence.end && start !== starts.at(-1)) {
          starts.push(start);
          sentences.push(sentence);
        }
      }
    }
    return { words, sentences, starts };
  }

  private adjacent(direction: number) {
    for (let cursor = this.unit + direction; this.book.units[cursor]; cursor += direction) {
      const next = this.book.units[cursor];
      if (next.playable && next.linear !== false) return cursor;
    }
    return -1;
  }

  private indexAt(offset: number) {
    const words = this.prepared.words;
    const index = Math.min(firstAtOrAfter(words, offset), words.length - 1);
    if (index > 0 && words[index].start > offset && words[index - 1].end > offset) return index - 1;
    return index;
  }

  private load(unit: number, offset: number, play: boolean, last = false, sentence = false) {
    this.replacing = true;
    this.engine?.pause();
    if (this.unit !== unit || this.prepared === empty) this.prepared = this.prepare(unit);
    this.unit = unit;
    const { words } = this.prepared;
    this.engine = createPlayer(planDurations(words, this.preferences.wpm, this.preferences.timing), this.update);
    if (words.length) {
      const index = last ? (sentence ? this.prepared.starts.at(-1)! : words.length - 1) : this.indexAt(offset);
      if (index !== 0) this.engine.seek(index);
    }
    this.replacing = false;
    if (play) this.engine.play();
    else this.update(this.frame);
  }

  private update = (frame: PlaybackFrame) => {
    const starts = this.prepared.starts;
    let low = 0;
    let high = starts.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (starts[middle] <= frame.index) low = middle + 1;
      else high = middle;
    }
    this.selectedSentence = Math.max(0, low - 1);
    this.frame = frame;
    if (this.replacing) return;
    if (frame.state === "finished") {
      const next = this.adjacent(1);
      if (next >= 0) { this.load(next, 0, true); return; }
    }
    this.observer.forEach(listener => listener());
  };

  configure(preferences: Preferences) {
    const { wpm, timing } = this.preferences;
    this.preferences = preferences;
    if ((wpm !== preferences.wpm || timing !== preferences.timing) && this.word) {
      this.load(this.unit, this.word.start, this.frame.state === "playing");
    }
  }

  cue(location: Location) {
    if (location.unit === this.unit && this.prepared.words.length) {
      this.seek(this.indexAt(location.offset));
    } else {
      this.load(location.unit, location.offset, false);
    }
  }

  pause = () => this.engine?.pause();

  toggle = () => {
    if (this.frame.state === "playing") return this.pause();
    if (this.frame.state === "empty" || this.frame.state === "finished") {
      const first = this.book.units.findIndex(unit => unit.playable && unit.linear !== false);
      if (first >= 0) this.load(first, 0, true);
      return;
    }
    this.engine?.play();
  };

  seek = (index: number) => this.engine?.seek(index);

  step(direction: number, bySentence: boolean) {
    if (!this.count) {
      const next = this.adjacent(direction);
      if (next >= 0) this.load(next, 0, false, direction < 0, bySentence);
      return;
    }
    const target = bySentence ? this.prepared.starts[this.selectedSentence + direction] : this.frame.index + direction;
    const currentSentence = this.prepared.starts[this.selectedSentence];
    if (bySentence && direction < 0 && this.frame.index > currentSentence) this.seek(currentSentence);
    else if (target >= 0 && target < this.count) this.seek(target);
    else {
      const next = this.adjacent(direction);
      if (next >= 0) this.load(next, 0, false, direction < 0, bySentence);
      else this.seek(this.frame.index);
    }
  }
}
