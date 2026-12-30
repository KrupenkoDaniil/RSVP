import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { digest, directory, json } from "./archive";
import { readCopy, readSnapshot } from "./copy";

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
  readSnapshot(fixture("after/reading-data.json"), active, [old]);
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
