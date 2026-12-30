import type { EpubBook } from "./epub";
import type { PdfBook } from "./pdf";

export type SourceBook = (EpubBook | PdfBook) & { sha256: string; name: string };
export const fileLimit = 100 * 1024 * 1024;

export async function openBook(blob: Blob, name: string): Promise<SourceBook> {
  const format = /\.(epub|pdf)$/i.exec(name)?.[1].toLowerCase();
  if (!format) throw new Error("Choose an EPUB or PDF book.");
  if (!blob.size) throw new Error("The book file is empty.");
  if (blob.size > fileLimit) throw new Error("Choose a book under 100 MB.");
  const bytes = await blob.arrayBuffer();
  const digest = crypto.subtle.digest("SHA-256", bytes);
  const book = format === "epub"
    ? await (await import("./epub")).openEpub(bytes)
    : await (await import("./pdf")).openPdf(bytes);
  const sha256 = Array.from(new Uint8Array(await digest), byte => byte.toString(16).padStart(2, "0")).join("");
  return { ...book, sha256, name };
}

export type Book = SourceBook | (Omit<EpubBook, "format"> & {
  format: "rsvp";
  name: string;
  sha256: string;
  annotations: import("../annotations").Annotation[];
});
