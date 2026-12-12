import type { ReadingPosition } from "./positions";
import type { Preferences } from "./preferences";

export interface Account { id: number; email: string; name: string; photo: string | null; hasPassword: boolean }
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

async function request<T>(path: string, method = "GET", data?: unknown, accepted: number[] = []): Promise<T> {
  const headers = new Headers({ Accept: "application/json" });
  if (method !== "GET") {
    const csrf = document.cookie.split("; ").find(value => value.startsWith("csrftoken="))?.slice(10);
    if (csrf) headers.set("X-CSRFToken", decodeURIComponent(csrf));
  }
  if (data !== undefined && !(data instanceof FormData)) headers.set("Content-Type", "application/json");
  const response = await fetch("/api/" + path, {
    method, headers, credentials: "same-origin", cache: "no-store",
    ...(data === undefined ? {} : { body: data instanceof FormData ? data : JSON.stringify(data) }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok && !accepted.includes(response.status)) throw new ApiError(response.status, payload);
  return payload as T;
}

const auth = "auth/browser/v1/auth/";
type AuthFlow = { data?: { flows?: { id: string; is_pending?: boolean }[] } };
export const api = {
  session: () => request<{ account: Account | null }>("session/"),
  startAuth: (email: string, signup: boolean, password?: string, name?: string) =>
    request(auth + (signup ? "signup" : "code/request"), "POST", { email, ...(signup ? { password, first_name: name } : {}) }, [401]),
  passwordSignIn: (email: string, password: string) => request<AuthFlow>(auth + "login", "POST", { email, password }, [401]),
  resendCode: (signup: boolean) => request(auth + (signup ? "email/verify/resend" : "code/resend"), "POST", undefined, [401]),
  verify: (code: string, signup: boolean) =>
    request(auth + (signup ? "email/verify" : "code/confirm"), "POST", { [signup ? "key" : "code"]: code }),
  beginReset: (email: string) => request(auth + "password/request", "POST", { email }, [401]),
  resetPassword: (key: string, password: string) => request(auth + "password/reset", "POST", { key, password }, [401]),
  changePassword: (current_password: string, new_password: string) =>
    request("auth/browser/v1/account/password/change", "POST", { current_password, new_password }),
  reauthenticateCode: () => request(auth + "reauthenticate/code/request", "POST", undefined, [401]),
  confirmReauthentication: (code: string) => request(auth + "reauthenticate/code/confirm", "POST", { code }),
  profile: (data: FormData) => request<{ account: Account }>("profile/", "PATCH", data),
  signOut: () => request(auth + "session", "DELETE", undefined, [401]),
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
