import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, ApiError } from "./api";
import { ProgressSync } from "./progress";

const position = (offset: number) => ({ sha256: "a".repeat(64), unit: 0, offset, mappingVersion: 1 });
const saved = { position: position(1), revision: 3, finished: false };
const remote = { ...saved, revision: 4, position: position(9) };

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("recovers only the owner's latest pending word and original revision after restart", async () => {
  const write = vi.spyOn(api, "saveProgress").mockRejectedValueOnce(new TypeError("offline"))
    .mockRejectedValueOnce(new ApiError(409, remote)).mockResolvedValueOnce({ ...remote, revision: 5, position: position(6) });
  const first = new ProgressSync("1", "book", saved, vi.fn());
  first.track(position(5));
  first.track(position(6), true);
  await first.flush();
  first.close();
  expect(new ProgressSync("2", "book", remote, vi.fn()).hasPending).toBe(false);
  const conflict = vi.fn();
  const next = new ProgressSync("1", "book", remote, conflict);
  expect(next.latest).toEqual(position(6));
  await next.flush();
  expect(write).toHaveBeenLastCalledWith("book", position(6), 3, true);
  expect(conflict).toHaveBeenCalledWith(remote);
  next.resolve(true);
  await Promise.resolve();
  expect(write).toHaveBeenLastCalledWith("book", position(6), 4, true);
  expect(new ProgressSync("1", "book", remote, vi.fn()).hasPending).toBe(false);
});

it("clears the pending write when the reader accepts the other device's word", async () => {
  vi.spyOn(api, "saveProgress").mockRejectedValue(new ApiError(409, remote));
  const sync = new ProgressSync("1", "book", saved, vi.fn());
  sync.track(position(3));
  await sync.flush();
  sync.resolve(false);
  expect(new ProgressSync("1", "book", remote, vi.fn()).latest).toEqual(remote.position);
});

it("keeps a duplicate offline import pending across sign-out until the owner chooses", async () => {
  const write = vi.spyOn(api, "saveProgress").mockRejectedValue(new ApiError(409, remote));
  const sync = new ProgressSync("1", "book", remote, vi.fn());
  sync.trackImport(position(12));
  sync.close();
  const conflict = vi.fn();
  const restored = new ProgressSync("1", "book", remote, conflict);
  expect(restored.latest).toEqual(position(12));
  await restored.flush();
  expect(write).toHaveBeenCalledWith("book", position(12), 0, false);
  expect(conflict).toHaveBeenCalledWith(remote);
  restored.resolve(false);
  expect(restored.latest).toEqual(remote.position);
});
