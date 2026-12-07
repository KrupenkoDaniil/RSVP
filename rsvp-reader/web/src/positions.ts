export const mappingVersion = 1;

export interface Location {
  unit: number;
  offset: number;
}

export interface ReadingPosition extends Location {
  sha256: string;
  mappingVersion: number;
}

export interface Passage {
  start: number;
  end: number;
}

export interface Block {
  start: number;
  text: string;
}

export function position(sha256: string, location: Location): ReadingPosition {
  return { ...location, sha256, mappingVersion };
}

export function resolves(saved: ReadingPosition, sha256: string, units: { text: string }[]) {
  return saved.sha256 === sha256 && saved.mappingVersion === mappingVersion &&
    Number.isInteger(saved.unit) && Number.isInteger(saved.offset) &&
    saved.offset >= 0 && saved.offset < (units[saved.unit]?.text.length ?? 0);
}

export function blockAt(blocks: Block[], offset: number) {
  return blocks.findLast(block => block.start <= offset) ?? blocks[0];
}

export function sentenceRanges(block: Block, locale: string): Passage[] {
  return Array.from(new Intl.Segmenter(locale, { granularity: "sentence" }).segment(block.text),
    ({ index, segment }) => ({
      start: block.start + index,
      end: block.start + index + segment.length,
    }));
}

export function firstAtOrAfter<T extends { start: number }>(items: readonly T[], offset: number) {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (items[middle].start < offset) low = middle + 1;
    else high = middle;
  }
  return low;
}
