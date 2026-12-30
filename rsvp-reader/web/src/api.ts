import { origin, packaged, localOnly, finishLogout, restore, persist, queueLogout, revokeSessions } from "./native";
import type { ReadingPosition } from "./positions";
import type { Preferences } from "./preferences";

export interface Account { id: number; username: string; email: string; name: string; photo: string | null; hasPassword: boolean }
export type ReadingStatus = "new" | "reading" | "finished";
export interface BookDetails {
  title: string;
  author: string;
  format: "epub" | "pdf";
  sha256: string;
}
export interface LibraryBook extends BookDetails {
  id: string;
  size: number;
  readingStatus: ReadingStatus;
  lastReadAt: string | null;
}
export interface SavedProgress { position: ReadingPosition | null; revision: number; finished: boolean }

export class ApiError extends Error {
  constructor(readonly status: number, readonly data: Record<string, unknown>) {
    const errors = data.errors as { message?: string }[] | undefined;
    const fieldError = Object.values(data).find(value => Array.isArray(value) && typeof value[0] === "string") as string[] | undefined;
    super(String(data.detail ?? errors?.[0]?.message ?? fieldError?.[0] ?? (status === 429 ? "Too many requests. Try again shortly." :
      status === 403 ? "Your session may have expired. Sign in and try again." : `Request failed (${status}).`)));
  }
}

// Only packaged builds set an API origin. Browser builds keep same-origin CSRF.

if (origin && (new URL(origin).origin !== origin || !origin.startsWith("https://"))) {
  throw new Error("VITE_APP_API_ORIGIN must be an HTTPS origin.");
}
const client = origin ? "app" : "browser";
let token: string | undefined;
let owner: Account | null = null;
let checkPending = false;
let checking = false;

let lockLibrary: (() => void) | undefined;
export function bindAccount(account: Account | null, onExpiry?: () => void) {
  lockLibrary = account ? onExpiry : undefined;
  owner = account;
  if (!account) checkPending = false;
}

function credentials(): RequestInit & { headers: Headers } {
  const headers = new Headers();
  if (owner) headers.set("X-RSVP-Account", String(owner.id));
  if (origin && token) headers.set("X-Session-Token", token);
  return { headers, credentials: origin ? "omit" : "same-origin", cache: "no-store", redirect: "error" };
}

export async function fetchPhoto(path: string) {
  const response = await fetch(origin + path, credentials());
  if (!response.ok) throw new Error("Profile photo unavailable.");
  return response.blob();
}

async function request<T>(path: string, method = "GET", data?: unknown, accepted: number[] = []): Promise<T> {
  const sentToken = token;
  const sentOwner = owner;
  const options = credentials();
  const { headers } = options;
  headers.set("Accept", "application/json");
  if (!origin && method !== "GET") {
    const csrf = document.cookie.split("; ").find(value => value.startsWith("csrftoken="))?.slice(10);
    if (csrf) headers.set("X-CSRFToken", decodeURIComponent(csrf));
  }
  if (data !== undefined && !(data instanceof FormData)) headers.set("Content-Type", "application/json");
  const response = await fetch(origin + "/api/" + path, {
    ...options, method,
    ...(data === undefined ? {} : { body: data instanceof FormData ? data : JSON.stringify(data) }),
  });
  const payload = await response.json().catch(() => ({}));
  if (origin && path.startsWith("auth/")) {
    if (sentToken !== token || sentOwner !== owner) throw new Error("Account changed.");
    if (packaged && owner && response.status === 410) {
      token = undefined;
      lockLibrary?.();
      await persist(null);
      throw new ApiError(response.status, payload);
    }
    if (response.status === 410 || (method === "DELETE" && response.status === 401)) token = undefined;
    else if (payload.meta?.session_token) token = payload.meta.session_token;
    if (sentToken !== token) {
      const changedPassword = response.ok && path.endsWith("/account/password/change");
      const account = owner && changedPassword ? { ...owner, hasPassword: true } : undefined;
      const replacement = token;
      await persist(token ? { token, account } : null);
      if (replacement !== token || sentOwner !== owner) throw new Error("Account changed.");
    }
  }
  if (packaged && owner && sentToken === token && [401, 403].includes(response.status) && !path.startsWith("auth/")) {
    checkPending = true;
  }
  if (!response.ok && !accepted.includes(response.status)) throw new ApiError(response.status, payload);
  return payload as T;
}

const auth = `auth/${client}/v1/auth/`;
type AuthFlow = { data?: { flows?: { id: string; is_pending?: boolean }[] } };
async function session(previous = owner?.id) {
  if (localOnly) return { account: null, usernameSignup: false };
  if (packaged) await finishLogout();
  const sent = token;
  const result = await request<{ account: Account | null; usernameSignup: boolean }>("session/").catch(error => {
    if (packaged && previous && error instanceof ApiError && [401, 403, 410].includes(error.status)) {
      return { account: null, usernameSignup: false };
    }
    throw error;
  });
  if (result.account === undefined) throw new Error("Invalid session response.");
  if (packaged && token && token === sent) {
    if (result.account) await persist({ token, account: result.account });
    else if (previous) {
      token = undefined;
      await persist(null);
    }
  }
  return result;
}

export const api = {
  session,
  async bootstrap() {
    const cached = await restore();
    token = cached?.token;
    void revokeSessions().catch(() => undefined);
    try {
      return await session(cached?.account?.id);
    } catch (error) {
      if (cached?.account && (error instanceof TypeError || (error instanceof ApiError && error.status >= 500))) {
        checkPending = true;
        return { account: cached.account, usernameSignup: false };
      }
      throw error;
    }
  },
  async recheck(reconnected: boolean) {
    if (!packaged || !owner) return;
    if (reconnected) checkPending = true;
    if (!checkPending || checking || !navigator.onLine) return;
    checking = true;
    const previous = owner;
    try {
      const result = await session();
      if (owner !== previous) return;
      checkPending = false;
      return result;
    } finally {
      checking = false;
    }
  },
  usernameAuth: (username: string, password: string, signup: boolean) =>
    request(auth + (signup ? "signup" : "login"), "POST", { username, password }),
  startAuth: (email: string, signup: boolean, password?: string, name?: string) =>
    request(auth + (signup ? "signup" : "code/request"), "POST", { email, ...(signup ? { password, first_name: name } : {}) }, [401]),
  passwordSignIn: (email: string, password: string) => request<AuthFlow>(auth + "login", "POST", { email, password }, [401]),
  resendCode: (signup: boolean) => request(auth + (signup ? "email/verify/resend" : "code/resend"), "POST", undefined, [401]),
  verify: (code: string, signup: boolean) =>
    request(auth + (signup ? "email/verify" : "code/confirm"), "POST", { [signup ? "key" : "code"]: code }),
  beginReset: (email: string) => request(auth + "password/request", "POST", { email }, [401]),
  resetPassword: (key: string, password: string) => request(auth + "password/reset", "POST", { key, password }, [401]),
  changePassword: (current_password: string, new_password: string) =>
    request(`auth/${client}/v1/account/password/change`, "POST", { current_password, new_password }),
  reauthenticateCode: () => request(auth + "reauthenticate/code/request", "POST", undefined, [401]),
  confirmReauthentication: (code: string) => request(auth + "reauthenticate/code/confirm", "POST", { code }),
  async profile(data: FormData) {
    const sent = token;
    const result = await request<{ account: Account }>("profile/", "PATCH", data);
    if (packaged) {
      if (!sent || sent !== token || owner?.id !== result.account.id) throw new Error("Account changed.");
      await persist({ token: sent, account: result.account });
      if (sent !== token) throw new Error("Account changed.");
    }
    return result;
  },
  async signOut() {
    if (!packaged) return request(auth + "session", "DELETE", undefined, [401]);
    const previous = token;
    token = undefined;
    try {
      await queueLogout(previous, owner);
    } catch (error) {
      token = previous;
      throw error;
    }
    void revokeSessions().catch(() => undefined);
  },
  library: () => request<LibraryBook[]>("books/"),
  renameBook: (id: string, title: string) => request<LibraryBook>(`books/${id}/`, "PATCH", { title }),
  deleteBook: (id: string) => request(`books/${id}/`, "DELETE", undefined, [404]),
  preferences: () => request<Preferences>("preferences/"),
  updatePreferences: (data: Partial<Preferences>) => request<Preferences>("preferences/", "PATCH", data),
  progress: (id: string) => request<SavedProgress>(`books/${id}/progress/`),
  saveProgress: (id: string, position: ReadingPosition, expectedRevision: number, finished: boolean) =>
    request<SavedProgress>(`books/${id}/progress/`, "PUT", { position, expectedRevision, finished }),

  async upload(file: Blob, document: BookDetails) {
    const { book, transfer } = await request<{ book: LibraryBook; transfer?: { url: string; headers: Record<string, string> } }>(
      "books/upload/", "POST", {
        title: document.title.slice(0, 300), author: document.author.slice(0, 300),
        sha256: document.sha256, format: document.format, size: file.size,
      });
    if (!transfer) return book;
    const sent = await fetch(transfer.url, {
      method: "PUT", mode: "cors", credentials: "omit", redirect: "error", headers: transfer.headers, body: file,
    });
    if (!sent.ok && ![409, 412].includes(sent.status)) throw new Error("Storage rejected the upload. Try again.");
    return request<LibraryBook>(`books/${book.id}/confirm/`, "POST", {});
  },

  async download(id: string) {
    const { url } = await request<{ url: string }>(`books/${id}/download/`);
    const response = await fetch(url, { credentials: "omit", cache: "no-store", redirect: "error" });
    if (!response.ok) throw new Error("The book could not be downloaded. Try reopening it.");
    return response.blob();
  },
};
