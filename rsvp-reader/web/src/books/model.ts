import type { Block } from "../positions";

export interface SourceUnit {
  label: string;
  text: string;
  blocks: Block[];
  playbackBlocks?: Block[];
  playable: boolean;
  linear?: boolean;
}

export interface Destination {
  unit: number;
  offset: number;
  label: string;
  anchor?: string;
  depth?: number;
}

export interface DocumentBook<T extends SourceUnit> {
  title: string;
  author: string;
  locale: string;
  units: T[];
  contents: Destination[];
  main?: Destination;
  dispose(): void;
}

export function sourceUnit(label: string, paragraphs: string[]): SourceUnit {
  let start = 0;
  const blocks = paragraphs.map(text => {
    const block = { start, text };
    start += text.length + 2;
    return block;
  });
  const text = paragraphs.join("\n\n");
  return { label, text, blocks, playable: /[\p{L}\p{N}]/u.test(text) };
}

export function readingLocale(language: string | undefined, text: string) {
  if (language?.toLowerCase().startsWith("ru")) return "ru";
  if (language?.toLowerCase().startsWith("en")) return "en";
  return /\p{Script=Cyrillic}/u.test(text) ? "ru" : "en";
}
