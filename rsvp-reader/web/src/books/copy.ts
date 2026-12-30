import { z } from "zod";
import { check, digest, directory, json } from "./archive";
import { tokenize } from "../playback";

const number = z.int().nonnegative();
const text = z.string().trim().min(1);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const point = z.strictObject({ block: number, offset: number });
const destination = { label: text, at: point };
const file = { path: z.string(), bytes: number, sha256: hash };
const manifest = z.strictObject({
  format: z.literal("rsvp"), version: z.literal(1), sourceSha256: hash, sourceFormat: z.enum(["epub","pdf"]),
  title: text, author: z.string(), language: text, start: point,
  contents: z.array(z.strictObject({ ...destination, depth: number })).min(1),
  pages: z.array(z.strictObject(destination)),
  groups: z.array(z.strictObject({ ...file, first: number, count: number.positive() })).min(1),
  assets: z.array(z.strictObject({ ...file, mediaType: z.literal("image/png") })),
  metadata: z.strictObject({
    cover: text.optional(), publisher: z.string().optional(), description: z.string().optional(),
    identifiers: z.array(z.string()).optional(), sourceTitle: z.string().optional(),
    extra: z.record(z.string(), z.string()).optional(),
  }).optional(),
});
const range = { start: number, end: number };
const span = z.strictObject({
  ...range, kind: z.enum(["italic","bold","sup","sub","code","link","footnoteRef","math"]),
  target: point.optional(), href: z.url({ protocol: /^https$/ }).optional(),
  asset: text.optional(), alt: z.string().optional(),
});
const block = z.strictObject({
  id: number, kind: z.enum(["heading","paragraph","caption","footnote","table","listItem","equation"]),
  text: z.string(), level: z.int().min(1).max(6).optional(), linear: z.boolean().optional(),
  language: text.optional(), listDepth: number.optional(), bullet: z.string().optional(),
  spans: z.array(span).default([]), asset: text.optional(), alt: z.string().optional(),
  cells: z.array(z.strictObject({ ...range, row: number, column: number })).min(1).optional(),
  figures: z.array(z.strictObject({ offset: number, asset: text, alt: z.string(), captionBlock: number.optional() })).default([]),
});
export type CopyBlock = z.infer<typeof block>;
export type Point = z.infer<typeof point>;
const group = z.strictObject({ blocks: z.array(block) });
const graphemes = new Intl.Segmenter();
function boundary(value: string, offset: number) {
  check(offset === value.length || graphemes.segment(value).containing(offset)?.index === offset);
}
function resolve(blocks: CopyBlock[], at: Point) {
  const target = blocks[at.block];
  check(target);
  boundary(target.text, at.offset);
  return target;
}

export function validateCells({ text, cells, kind, asset }: CopyBlock) {
  if (!cells) {
    check(kind !== "table" || asset);
    return;
  }
  check(kind === "table");
  let row = 0, column = 0, start = 0;
  for (const cell of cells) {
    check(cell.row === row && cell.column === column && cell.start === start);
    while (start < text.length && text[start] !== "\t" && text[start] !== "\n") start++;
    check(cell.end === start);
    if (text[start++] === "\n") { row++; column = 0; }
    else column++;
  }
  check(start === text.length + 1);
}

export function continuous(b: CopyBlock) {
  return b.linear !== false && ["paragraph", "listItem", "heading"].includes(b.kind);
}

export interface RecordIdentity {
  bookId: string;
  sourceSha256: string;
  copySha256: string;
  bytes: number;
}

export async function readCopy(bytes: Uint8Array<ArrayBuffer>, record: RecordIdentity) {
  check(bytes.length === record.bytes && await digest(bytes) === record.copySha256);
  const entries = directory(bytes);
  const info = manifest.parse(json(await entries.get("manifest.json")!()));
  check(info.sourceSha256 === record.sourceSha256 && entries.size === 1 + info.groups.length + info.assets.length);
  async function load(entry: typeof info.groups[number] | typeof info.assets[number]) {
    const read = entries.get(entry.path);
    check(read);
    entries.delete(entry.path);
    const data = await read();
    check(data.length === entry.bytes && await digest(data) === entry.sha256);
    return data;
  }
  const blocks: CopyBlock[] = [];
  for (const entry of info.groups) {
    check(entry.path.startsWith("blocks/") && entry.first === blocks.length);
    const items = group.parse(json(await load(entry))).blocks;
    check(items.length === entry.count);
    for (const item of items) {
      check(item.id === blocks.length);
      blocks.push(item);
    }
  }
  const assets = new Map<string, Blob>();
  for (const entry of info.assets) {
    check(entry.path.startsWith("assets/"));
    const data = await load(entry);
    const blob = new Blob([data], { type: entry.mediaType });
    const header = new DataView(data.buffer, data.byteOffset, data.length);
    check(header.getBigUint64(0) === 0x89504e470d0a1a0an && header.getUint32(12) === 0x49484452);
    const width = header.getUint32(16), height = header.getUint32(20);
    check(width > 0 && height > 0 && width <= 8192 && height <= 8192 && width * height <= 16_000_000);
    const bitmap = await createImageBitmap(blob);
    bitmap.close();
    assets.set(entry.path, blob);
  }
  if (info.metadata?.cover) check(assets.has(info.metadata.cover));
  const first = resolve(blocks, info.start);
  check(continuous(first) && tokenize(first.text, info.language).some(t => t.coreStart >= info.start.offset));
  let depth = -1;
  for (const item of info.contents) {
    check(item.depth <= depth + 1 && item.at.offset === 0);
    resolve(blocks, item.at);
    depth = item.depth;
  }
  for (const item of info.pages) resolve(blocks, item.at);
  for (const item of blocks) {
    check((item.kind === "heading") === (item.level !== undefined));
    check(item.text.trim() || (item.kind === "equation" && item.asset));
    if (item.asset) check(assets.has(item.asset) && ["table","equation"].includes(item.kind));
    validateCells(item);
    for (const figure of item.figures) {
      boundary(item.text, figure.offset);
      check(assets.has(figure.asset));
      if (figure.captionBlock !== undefined) check(blocks[figure.captionBlock]?.kind === "caption");
    }
    for (const part of item.spans) {
      boundary(item.text, part.start);
      boundary(item.text, part.end);
      check(part.start < part.end);
    }
    for (const s of item.spans) {
      if (s.asset) check(s.kind === "math" && assets.has(s.asset));
      check((s.kind === "link" || s.kind === "footnoteRef") === Boolean(s.target || s.href));
      if (s.href) check(!s.target && s.kind === "link");
      if (s.target) {
        const target = resolve(blocks, s.target);
        if (s.kind === "footnoteRef") check(target.kind === "footnote");
      }
    }
  }
  return { info, blocks, assets, record: { ...record } };
}
export type Copy = Awaited<ReturnType<typeof readCopy>>;

const uuid = z.uuid().lowercase();
const time = z.iso.datetime({ precision: 3 });
const location = { copySha256: hash, placement: z.enum(["verified","review"]) };
const snapshot = z.strictObject({
  format: z.literal("rsvp-reading-data"), version: z.literal(1), bookId: uuid, sourceSha256: hash,
  revision: number, currentCopySha256: hash,
  progress: z.strictObject({ revision: number, finished: z.boolean(),
    position: z.strictObject({ ...location, ...point.shape, kind: z.enum(["word","formula"]) }).nullable() }),
  annotations: z.array(z.strictObject({
    ...location, id: uuid, kind: z.enum(["highlight","note"]), comment: z.string().max(2000).optional(),
    updatedAt: time, start: point, end: point, quote: z.strictObject({ text: z.string(), spans: z.array(span) }),
  })),
  deletions: z.array(z.strictObject({ id: uuid, deletedAt: time })),
});

export function readSnapshot(bytes: Uint8Array<ArrayBuffer>, active: Copy, retained: Copy[] = []) {
  const data = snapshot.parse(json(bytes));
  const { bookId, sourceSha256, copySha256 } = active.record;
  check(data.bookId === bookId && data.sourceSha256 === sourceSha256 && data.currentCopySha256 === copySha256);
  function lookup(item: z.infer<typeof snapshot>["annotations"][number] | NonNullable<typeof data.progress.position>) {
    const copy = item.placement === "verified" ? active : retained.find(c => c.record.copySha256 === item.copySha256);
    check(copy && copy.record.bookId === bookId && copy.record.sourceSha256 === sourceSha256 &&
      copy.record.copySha256 === item.copySha256 && (item.placement === "verified" || item.copySha256 !== copySha256));
    return copy;
  }
  const p = data.progress.position;
  if (p) {
    const copy = lookup(p);
    const b = resolve(copy.blocks, p);
    check(p.kind === "word" ? continuous(b) && tokenize(b.text, copy.info.language).some(t => t.coreStart === p.offset) :
      (b.kind === "equation" && !p.offset) || b.spans.some(s => s.kind === "math" && s.start === p.offset));
  }
  const ids = new Set([...data.deletions, ...data.annotations].map(a => a.id));
  check(ids.size === data.deletions.length + data.annotations.length);
  const ranges = new Set<string>();
  for (const item of data.annotations) {
    const { start, end, quote } = item;
    const { blocks } = lookup(item);
    resolve(blocks, start);
    resolve(blocks, end);
    check(item.kind === "note" ? item.comment?.trim() : item.comment === undefined);
    check(start.block < end.block || (start.block === end.block && start.offset < end.offset));
    const key = JSON.stringify([item.copySha256, start, end]);
    check(!ranges.has(key));
    ranges.add(key);
    let value = "";
    const spans = [];
    for (let i = start.block; i <= end.block; i++) {
      const b = blocks[i];
      const from = i === start.block ? start.offset : 0;
      const to = i === end.block ? end.offset : b.text.length;
      if (i !== start.block) value += "\n\n";
      for (const s of b.spans) {
        const left = Math.max(from, s.start), right = Math.min(to, s.end);
        if (left < right) spans.push({ ...s, start: value.length + left - from, end: value.length + right - from });
      }
      value += b.text.slice(from, to);
      check(value.length <= quote.text.length);
    }
    check(value.trim() && quote.text === value && JSON.stringify(spans) === JSON.stringify(quote.spans));
  }
  return data;
}
