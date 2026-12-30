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
    .mockResolvedValueOnce(Response.json({}, { status: 503 }))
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
  await revokeSessions();
  expect(fetch.mock.calls[5][1].headers["X-Session-Token"]).toBe("first");
  expect((await restore())?.token).toBe("second");
});

it("isolates equal numeric account IDs on different servers", async () => {
  const scope = async (server: string) => {
    vi.resetModules();
    vi.stubEnv("VITE_APP_API_ORIGIN", server);
    return (await import("./native")).scopeFor({ id: 1 });
  };
  expect(await scope("https://a.example")).not.toBe(await scope("https://b.example"));
});

it("retries a failed reconnect and clears an expired token before the next login", async () => {
  vi.resetModules();
  vi.stubEnv("VITE_APP_API_ORIGIN", "https://expire.example");
  vi.stubGlobal("navigator", { onLine: true });
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ meta: { session_token: "old" } }))
    .mockResolvedValueOnce(Response.json({ account: { id: 3 } }))
    .mockRejectedValueOnce(new TypeError("reconnecting"))
    .mockResolvedValueOnce(Response.json({ account: null }))
    .mockResolvedValueOnce(Response.json({ meta: { session_token: "new" } }));
  vi.stubGlobal("fetch", fetch);
  const { api, bindAccount } = await import("./api");
  await api.usernameAuth("one", "pass", false);
  bindAccount((await api.session()).account);
  await expect(api.recheck(true)).rejects.toThrow();
  expect((await api.recheck(false))?.account).toBeNull();
  bindAccount(null);
  expect(await (await import("./native")).restore()).toBeNull();
  await api.usernameAuth("two", "pass", false);
  expect(fetch.mock.calls[4][1].headers.has("X-Session-Token")).toBe(false);
});

it("clears synced history including removed files and keeps pending work", async () => {
  const { clearSyncedActivity } = await import("./books/library");
  const keys = ["rsvp-activity:a:synced", "rsvp-activity:a:removed", "rsvp-activity:a:pending",
    "rsvp-activity:b:synced", "rsvp-pending:a:book", "rsvp-annotations:a:book"];
  const removeItem = vi.fn();
  vi.stubGlobal("localStorage", { ...Object.fromEntries(keys.map(key => [key, "value"])), removeItem });
  clearSyncedActivity("a", [{ sha256: "synced", remoteId: "book" }, { sha256: "pending" }]);
  expect(removeItem.mock.calls.flat()).toEqual(keys.slice(0, 2));
});

it("keeps the authenticated owner after password rotation and offline restart", async () => {
  vi.resetModules();
  vi.stubEnv("VITE_APP_API_ORIGIN", "https://password.example");
  vi.stubGlobal("navigator", { onLine: false });
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ meta: { session_token: "old" } }))
    .mockResolvedValueOnce(Response.json({ account: { id: 7 } }))
    .mockResolvedValueOnce(Response.json({ meta: { session_token: "new" } }))
    .mockRejectedValueOnce(new TypeError("offline"));
  vi.stubGlobal("fetch", fetch);
  const { api, bindAccount } = await import("./api");
  await api.usernameAuth("reader", "pass", false);
  bindAccount((await api.session()).account);
  await api.changePassword("pass", "new password");
  vi.resetModules();
  const restarted = (await import("./api")).api;
  expect((await restarted.bootstrap()).account).toMatchObject({ id: 7, hasPassword: true });
  expect(fetch.mock.calls[3][1].headers.get("X-Session-Token")).toBe("new");
});

it("restores the edited profile on offline restart", async () => {
  vi.resetModules();
  vi.stubEnv("VITE_APP_API_ORIGIN", "https://profile.example");
  vi.stubGlobal("navigator", { onLine: false });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ meta: { session_token: "login" } }))
    .mockResolvedValueOnce(Response.json({ account: { id: 5, name: "Old" } }))
    .mockResolvedValueOnce(Response.json({ account: { id: 5, name: "New" } }))
    .mockRejectedValueOnce(new TypeError("offline")));
  const { api, bindAccount } = await import("./api");
  await api.usernameAuth("reader", "pass", false);
  bindAccount((await api.session()).account);
  await api.profile(new FormData());
  vi.resetModules();
  expect((await (await import("./api")).api.bootstrap()).account?.name).toBe("New");
});

it("rejects a password change returned after Android sign-out", async () => {
  vi.resetModules();
  vi.stubEnv("VITE_APP_API_ORIGIN", "https://late.example");
  vi.stubGlobal("navigator", { onLine: false });
  let resolve!: (value: Response) => void;
  const reply = new Promise<Response>(done => { resolve = done; });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ meta: { session_token: "before" } }))
    .mockResolvedValueOnce(Response.json({ account: { id: 1 } }))
    .mockReturnValueOnce(reply));
  const { api, bindAccount } = await import("./api");
  await api.usernameAuth("reader", "pass", false);
  bindAccount((await api.session()).account);
  const change = api.changePassword("pass", "new password");
  await api.signOut();
  bindAccount(null);
  resolve(Response.json({ meta: { session_token: "late" } }));
  await expect(change).rejects.toThrow("Account changed");
  expect(await (await import("./native")).restore()).toBeNull();
});

it("retries interrupted download removal on restart independently of revocation", async () => {
  vi.resetModules();
  vi.stubEnv("VITE_APP_API_ORIGIN", "https://cleanup.example");
  vi.stubGlobal("navigator", { onLine: false });
  const library = await import("./books/library");
  vi.spyOn(library, "deviceBooks").mockRejectedValueOnce(new Error("busy"));
  const native = await import("./native");
  await native.queueLogout("old", { id: 4, username: "r", email: "", photo: null, name: "", hasPassword: true });
  await expect(native.finishLogout()).rejects.toThrow("busy");
  vi.resetModules();
  const restarted = await import("./books/library");
  const book = { scope: "https://cleanup.example:4", title: "Book", author: "", format: "pdf" as const, file: new Blob() };
  const linked = { ...book, sha256: "linked", remoteId: "id" };
  vi.spyOn(restarted, "deviceBooks").mockResolvedValue([linked, { ...book, sha256: "pending" }]);
  const write = vi.spyOn(restarted, "writeDeviceBook").mockResolvedValue();
  vi.stubGlobal("localStorage", {});
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ account: null })));
  const { api } = await import("./api");
  await api.bootstrap();
  expect(write.mock.calls).toEqual([[linked, true]]);
  expect(storage.get("session:https://cleanup.example")).toMatchObject({ login: null, revoked: ["old"] });
  await api.session();
  expect(write).toHaveBeenCalledTimes(1);
});

it("locks the library immediately on a password change with an expired token", async () => {
  vi.resetModules();
  vi.stubEnv("VITE_APP_API_ORIGIN", "https://expired-password.example");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ meta: { session_token: "expired" } }))
    .mockResolvedValueOnce(Response.json({ account: { id: 6 } }))
    .mockResolvedValueOnce(Response.json({}, { status: 410 })));
  const { api, bindAccount } = await import("./api");
  const lock = vi.fn(() => bindAccount(null));
  await api.usernameAuth("reader", "pass", false);
  bindAccount((await api.session()).account, lock);
  await expect(api.changePassword("pass", "new password")).rejects.toMatchObject({ status: 410 });
  expect(lock).toHaveBeenCalledOnce();
  expect(await (await import("./native")).restore()).toBeNull();
});
