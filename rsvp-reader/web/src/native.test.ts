import { expect, it, vi } from "vitest";

const storage = new Map<string, unknown>();
vi.mock("@capacitor/core", () => ({ Capacitor: { getPlatform: () => "android" } }));
vi.mock("@capacitor/app", () => ({ App: {} }));
vi.mock("@aparajita/capacitor-secure-storage", () => ({
  SecureStorage: { get: (key: string) => storage.get(key), set: (key: string, data: unknown) => storage.set(key, data) },
}));

it("restores only the active session offline and revokes signed-out tokens separately", async () => {
  vi.stubEnv("VITE_APP_API_ORIGIN", "https://reader.example.com");
  vi.stubGlobal("navigator", { onLine: false });
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ meta: { session_token: "first" } }))
    .mockResolvedValueOnce(Response.json({ account: { id: 1 } }))
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValueOnce(Response.json({ meta: { session_token: "second" } }))
    .mockResolvedValueOnce(Response.json({}, { status: 401 }));
  vi.stubGlobal("fetch", fetch);
  const { api } = await import("./api");
  await api.usernameAuth("one", "pass", false);
  await api.session();
  vi.resetModules();
  const restarted = (await import("./api")).api;
  expect((await restarted.bootstrap()).account?.id).toBe(1);
  await restarted.signOut();
  const { restore, revokeSessions } = await import("./native");
  expect(await restore()).toBeNull();
  await restarted.usernameAuth("two", "pass", false);
  vi.stubGlobal("navigator", { onLine: true });
  await revokeSessions();
  expect(fetch.mock.calls[4][1].headers["X-Session-Token"]).toBe("first");
  expect((await restore())?.token).toBe("second");
});
