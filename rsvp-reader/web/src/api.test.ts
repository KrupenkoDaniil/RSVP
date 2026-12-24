import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it("uses the app session only for the configured API and clears it on logout", async () => {
  vi.stubEnv("VITE_APP_API_ORIGIN", "https://reader.example.com");
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ meta: { session_token: "app-session" } }))
    .mockResolvedValueOnce(Response.json({ url: "https://storage.example.com/book" }))
    .mockResolvedValueOnce(new Response("book"))
    .mockResolvedValueOnce(Response.json({}, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ account: null }));
  vi.stubGlobal("fetch", fetch);
  const { api, bindAccount } = await import("./api");
  await api.usernameAuth("reader", "example", false);
  bindAccount({ id: 8, username: "reader", email: "", name: "", photo: null, hasPassword: true });
  await api.download("book");
  await api.signOut();
  bindAccount(null);
  await api.session();
  expect(fetch.mock.calls[0][0]).toBe("https://reader.example.com/api/auth/app/v1/auth/login");
  const request = fetch.mock.calls[1][1];
  expect(request.credentials).toBe("omit");
  expect(request.headers.get("X-Session-Token")).toBe("app-session");
  expect(request.headers.get("X-RSVP-Account")).toBe("8");
  expect(fetch.mock.calls[2][1].headers).toBeUndefined();
  expect(fetch.mock.calls[4][1].headers.has("X-Session-Token")).toBe(false);
});
