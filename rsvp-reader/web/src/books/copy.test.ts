import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { copyView } from "./copyView";
import { digest, directory, json } from "./archive";
import { readCopy, readSnapshot, validateCells } from "./copy";

const fixture = (path: string) => new Uint8Array(readFileSync("../../Documentation/examples/harbor/" + path));
const bytes = fixture("after/book.rsvp");
const resolved = fixture("resolved.json");
const { bookId, sourceSha256, currentCopySha256: copySha256 } = JSON.parse(new TextDecoder().decode(resolved));
const record = { bookId, sourceSha256, copySha256, bytes: bytes.length };
const encode = (s: string) => new TextEncoder().encode(s);

test("Harbor references stay on their own verified copies", async () => {
  const first = fixture("before/book.rsvp");
  const old = await readCopy(first, { ...record, bytes: first.length, copySha256: await digest(first) });
  const active = await readCopy(bytes, record);
  readSnapshot(fixture("before/reading-data.json"), old);
  expect(() => readSnapshot(fixture("after/reading-data.json"), active)).toThrow();
  const review = readSnapshot(fixture("after/reading-data.json"), active, [old]);
  expect(() => copyView(active, review)).toThrow("Passage needs review");
  const data = JSON.parse(new TextDecoder().decode(resolved));
  const bookmark = (offset: number) => {
    Object.assign(data.progress.position, { block: 2, offset });
    return readSnapshot(encode(JSON.stringify(data)), active);
  };
  expect(bookmark(3).progress.position?.offset).toBe(3);
  expect(() => bookmark(0)).toThrow();
  active.blocks[2].kind = "caption";
  expect(() => bookmark(3)).toThrow();
  active.blocks[2].kind = "paragraph";
  const damaged = bytes.slice();
  damaged[Buffer.from(bytes).indexOf("blocks/1.json") + 18] ^= 255;
  await expect(readCopy(damaged, { ...record, copySha256: await digest(damaged) })).rejects.toThrow();
  expect(readSnapshot(resolved, active).progress.position).toMatchObject({ block: 7, offset: 5 });
  for (const [path, value] of JSON.parse(new TextDecoder().decode(fixture("invalid.json")))) {
    const candidate = JSON.parse(new TextDecoder().decode(resolved));
    const parts = path.split(".");
    const field = parts.pop();
    parts.reduce((obj: any, key: string) => obj[key], candidate)[field] = value;
    expect(() => readSnapshot(encode(JSON.stringify(candidate)), active), path).toThrow();
  }
});

test("reject duplicate keys and unsafe, duplicate or oversized ZIP entries", () => {
  expect(() => json(encode('{"a":0,"\\u0061":1}'))).toThrow();
  for (const name of ["blocks/0.json", "../bad/1.json"]) {
    const bad = Buffer.from(bytes);
    bad.write(name, bad.indexOf("blocks/1.json"));
    bad.write(name, bad.lastIndexOf("blocks/1.json"));
    expect(() => directory(bad)).toThrow();
  }
  const bad = Buffer.from(bytes);
  bad.writeUInt32LE(0xffffffff, 22);
  bad.writeUInt32LE(0xffffffff, bad.lastIndexOf("manifest.json") - 22);
  expect(() => directory(bad)).toThrow();
});

test("image-only blocks keep a mapped image in the book pane", async () => {
  const active = await readCopy(bytes, record);
  const data = readSnapshot(resolved, active);
  active.blocks.push({ kind: "equation", id: 9, text: "", asset: "assets/x.png", alt: "x", figures: [], spans: [] });
  active.blocks.push({ kind: "paragraph", id: 10, text: "See \uFFFC now", figures: [],
    spans: [{ kind: "math", start: 4, end: 5, asset: "assets/inline.png", alt: "x" }] });
  const images: { dataset: { bookImage?: string } }[] = [];
  const { vi } = await import("vitest");
  vi.stubGlobal("document", { createElement(tag: string) {
    const element = { dataset: {}, append() {} };
    if (tag === "img") images.push(element);
    return element;
  } });
  try {
    copyView(active, data);
    expect(images.map(i => i.dataset.bookImage)).toEqual(["assets/x.png", "assets/inline.png"]);
  } finally { vi.unstubAllGlobals(); }
});

test("table cells match row and column boundaries exactly", () => {
  const first = { row: 0, column: 0, start: 0, end: 1 };
  const table = { kind: "table" as const, text: "A\tB\nC", id: 0, spans: [], figures: [] };
  const cells = [first, { row: 0, column: 1, start: 2, end: 3 }, { row: 1, column: 0, start: 4, end: 5 }];
  validateCells({ ...table, cells });
  expect(() => validateCells({ ...table, text: "A\tB", cells: [first, first] })).toThrow();
  expect(() => validateCells({ ...table, cells: cells.slice(0, 2) })).toThrow();
});
