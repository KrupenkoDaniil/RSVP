import { fileLimit } from "./open";

export function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("Invalid reading copy or reading data.");
}

export async function digest(bytes: Uint8Array<ArrayBuffer>) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
}

const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export function json(bytes: Uint8Array<ArrayBuffer>): unknown {
  check(bytes.length <= 8 * 1024 * 1024);
  const text = decoder.decode(bytes);
  const parsed = JSON.parse(text);
  // JSON.parse accepts duplicate keys. Compare decoded names, including escaped keys.
  const stack: Set<string>[] = [];
  for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)) {
    if (token === "{") stack.push(new Set());
    else if (token === "}") stack.pop();
    else {
      const key = token.endsWith(":");
      const value = JSON.parse(key ? token.slice(0, -1) : token);
      check(!/[\uD800-\uDFFF]/u.test(value));
      if (key) {
        const names = stack.at(-1)!;
        check(!names.has(value));
        names.add(value);
      }
    }
  }
  return parsed;
}

// v1 pilot accepts contiguous classic ZIP records without descriptors or extensions.
export function directory(bytes: Uint8Array<ArrayBuffer>) {
  check(bytes.length <= fileLimit && bytes.length >= 22);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const u16 = (i: number) => view.getUint16(i, true);
  const u32 = (i: number) => view.getUint32(i, true);
  const end = bytes.length - 22;
  const count = u16(end + 10);
  const central = u32(end + 16);
  check(u32(end) === 0x06054b50 && !u32(end + 4) && u16(end + 8) === count &&
    count <= 4096 && !u16(end + 20) && central + u32(end + 12) === end);
  const entries = new Map<string, () => Promise<Uint8Array<ArrayBuffer>>>();
  let local = 0, cursor = central, expanded = 0;
  for (let i = 0; i < count; i++) {
    check(u32(cursor) === 0x02014b50 && u32(local) === 0x04034b50 && u32(cursor + 42) === local);
    const length = u16(cursor + 28);
    const method = u16(cursor + 10);
    const size = u32(cursor + 24);
    const compressed = u32(cursor + 20);
    const start = local + 30 + length;
    const path = decoder.decode(bytes.subarray(local + 30, start));
    expanded += size;
    check(expanded <= fileLimit && size <= 8 * 1024 * 1024 && start + compressed <= central &&
      !(u16(cursor + 8) & ~0x800) && !u16(local + 28) && !u32(cursor + 30) && !u16(cursor + 34) &&
      bytes.subarray(local + 4, local + 28).every((b, j) => b === bytes[cursor + 6 + j]) &&
      path === decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + length)) && !entries.has(path));
    check(i === 0 ? path === "manifest.json" && method === 0 :
      /^blocks\/\d+\.json$/.test(path) ? method === 8 :
      /^assets\/(?:[\w-][\w.-]*\/)*[\w-][\w.-]*$/.test(path) && [0, 8].includes(method));
    const payload = bytes.subarray(start, start + compressed);
    entries.set(path, async () => {
      if (!method) {
        check(compressed === size);
        return payload;
      }
      const result = new Uint8Array(size);
      let offset = 0;
      await new Blob([payload]).stream().pipeThrough(new DecompressionStream("deflate-raw"))
        .pipeTo(new WritableStream({ write(chunk) {
          result.set(chunk, offset);
          offset += chunk.length;
        } }));
      check(offset === size);
      return result;
    });
    local = start + compressed;
    cursor += 46 + length;
  }
  check(local === central && cursor === end);
  return entries;
}
