import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { SecureStorage } from "@aparajita/capacitor-secure-storage";
import { clearSyncedActivity, deviceBooks, writeDeviceBook } from "./books/library";
import type { Account } from "./api";

export const android = Capacitor.getPlatform() === "android";
export const origin = import.meta.env.VITE_APP_API_ORIGIN || "";
export const localOnly = android && !origin;
export const packaged = android && Boolean(origin);
export function scopeFor(account: Pick<Account, "id"> | null) {
  if (!account) return "guest";
  return packaged ? origin + ":" + account.id : String(account.id);
}
type Login = { token: string; account?: Account };
const key = "session:" + origin;
type State = { login: Login | null; revoked: string[]; cleanup?: string };
let state: State = { login: null, revoked: [] };
let writing = Promise.resolve();

export async function restore() {
  if (packaged) state = await SecureStorage.get(key) as State | null ?? state;
  return state.login;
}

// Keep the logout queue and active session in one atomic, origin-specific record.
function update(change: (current: State) => State) {
  const operation = writing.then(async () => {
    const next = change(state);
    await SecureStorage.set(key, next);
    state = next;
  });
  writing = operation.catch(() => undefined);
  return operation;
}

export async function persist(login: Login | null) {
  if (packaged) await update(current => ({ ...current, login }));
}

export function queueLogout(token: string | undefined, owner: Account | null) {
  return update(current => ({
    login: null, revoked: token ? [...current.revoked, token] : current.revoked,
    cleanup: owner ? scopeFor(owner) : current.cleanup,
  }));
}

let cleaning: Promise<void> | undefined;
export async function finishLogout() {
  const scope = state.cleanup;
  if (!scope) return;
  cleaning ??= removeDownloads(scope).finally(() => { cleaning = undefined; });
  await cleaning;
}

async function removeDownloads(scope: string) {
  const books = await deviceBooks(scope);
  clearSyncedActivity(scope, books);
  await Promise.all(books.filter(book => book.remoteId).map(book => writeDeviceBook(book, true)));
  await update(current => ({ ...current, cleanup: undefined }));
}

let revoking = false;
export async function revokeSessions() {
  if (!packaged || !navigator.onLine || revoking || !state.revoked.length) return;
  revoking = true;
  try {
    await sendRevocations();
  } finally {
    revoking = false;
  }
}

async function sendRevocations() {
  for (const token of state.revoked) {
    const response = await fetch(origin + "/api/auth/app/v1/auth/session", {
      method: "DELETE", headers: { "X-Session-Token": token }, credentials: "omit", redirect: "error",
    });
    if (!response.ok && ![401, 410].includes(response.status)) return;
    await update(current => ({ ...current, revoked: current.revoked.filter(value => value !== token) }));
  }
}

export function listenAndroid(pause: () => void) {
  if (!android) return;
  const listeners = [
    App.addListener("pause", pause),
    App.addListener("backButton", ({ canGoBack }) => {
      const dialog = document.querySelector<HTMLButtonElement>('dialog[open] button[aria-label="Close dialog"]');
      if (dialog) dialog.click();
      else if (canGoBack) history.back();
      else void App.minimizeApp();
    }),
  ];
  return () => listeners.forEach(listener => void listener.then(handle => handle.remove()));
}
