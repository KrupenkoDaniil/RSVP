import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { StructTreeNode, TextContent, TextItem } from "pdfjs-dist/types/src/display/api";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { readingLocale, sourceUnit } from "./model";
import type { Destination, DocumentBook, SourceUnit } from "./model";

GlobalWorkerOptions.workerSrc = worker;

type Run = { item: TextItem; index: number; tag?: string; artifact: boolean };
type PdfGroup = { runs: Run[]; heading?: boolean };
type PdfAnchor = { start: number; x: number; y: number };
type Outline = NonNullable<Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>>;

export interface PdfUnit extends SourceUnit {
  headings: Set<number>;
}

export interface PdfBook extends DocumentBook<PdfUnit> {
  format: "pdf";
}

const textError = "This PDF needs an extractable text layer for its reading pages.";
const orderError = "The PDF text order could not be recovered. Open a copy with correctly tagged reading order.";
const sectionError = "This PDF is missing usable chapter navigation. It needs bookmarks or tagged headings.";
const blockRoles = /^(P|H[1-6]?|Title|LI|LBody|Caption|TD|TH|BlockQuote)$/i;
const headingRole = /^H[1-6]?$/i;
const chapterOne = /^(?:chapter\s+(?:1|i|one)|глава\s+(?:1|i|первая))(?=[\s.:\-–—]|$)/iu;
const frontMatter = /^(?:cover|title page|copyright|front matter|обложка|титульный лист)(?:\s|$)/iu;

function textRuns(content: TextContent) {
  const runs: Run[] = [];
  const active: { id?: string; artifact: boolean }[] = [];
  let index = 0;
  for (const item of content.items) {
    if ("str" in item) {
      const tag = active.findLast(value => value.id)?.id;
      if (item.str.trim()) runs.push({ item, index, tag, artifact: active.some(value => value.artifact) });
      index++;
    } else if (item.type === "endMarkedContent") {
      active.pop();
    } else {
      active.push({ id: item.id, artifact: "tag" in item && item.tag === "Artifact" });
    }
  }
  return runs;
}

function structureOrder(tree: StructTreeNode, runs: Run[]): PdfGroup[] | undefined {
  const byTag = new Map<string, Run[]>();
  for (const run of runs) {
    if (!run.tag || run.artifact) continue;
    const bucket = byTag.get(run.tag) ?? [];
    bucket.push(run);
    byTag.set(run.tag, bucket);
  }
  const groups: PdfGroup[] = [];
  const used = new Set<number>();
  let previousOwner: StructTreeNode | undefined;
  function visit(node: StructTreeNode, owner = node) {
    if (blockRoles.test(node.role)) owner = node;
    for (const child of node.children) {
      if ("role" in child) {
        visit(child, owner);
        continue;
      }
      const items = (byTag.get(child.id) ?? []).filter(run => !used.has(run.index));
      if (!items.length) continue;
      if (previousOwner !== owner) {
        groups.push({ runs: [], heading: headingRole.test(owner.role) });
        previousOwner = owner;
      }
      groups.at(-1)!.runs.push(...items);
      items.forEach(run => used.add(run.index));
    }
  }
  visit(tree);
  return groups.length && runs.every(run => run.artifact || used.has(run.index)) ? groups : undefined;
}

// For untagged pages, verify that stream order reads left-to-right across rows
// and top-to-bottom in one or more nonoverlapping columns.
function geometricOrder(runs: Run[]): PdfGroup[] | undefined {
  if (runs.some(({ item }) => item.dir === "rtl" || item.dir === "ttb" ||
    Math.abs(item.transform[1]) > 0.1 || Math.abs(item.transform[2]) > 0.1)) return;
  const groups: PdfGroup[] = [];
  let group: PdfGroup = { runs: [] };
  let left = Infinity;
  let right = -Infinity;
  let precedingRight = -Infinity;
  let previous: TextItem | undefined;
  for (const run of runs) {
    const item = run.item;
    const [, , , , x, y] = item.transform;
    if (previous) {
      const [, , , , px, py] = previous.transform;
      const tolerance = Math.max(2, Math.min(previous.height, item.height) * 0.42);
      const sameRow = Math.abs(y - py) <= tolerance;
      const verticalReset = y > py + tolerance;
      if (verticalReset) {
        precedingRight = right;
        left = Infinity;
        right = -Infinity;
      } else if (sameRow && (x < px - tolerance || x - (px + previous.width) > Math.max(30, previous.height * 3))) {
        return;
      }
      if (verticalReset || py - y > Math.max(previous.height, item.height) * 1.75) {
        groups.push(group);
        group = { runs: [] };
      }
    }
    left = Math.min(left, x);
    right = Math.max(right, x + item.width);
    if (left < precedingRight - 2) return;
    group.runs.push(run);
    previous = item;
  }
  if (group.runs.length) groups.push(group);
  return groups;
}

function pageText(groups: PdfGroup[], number: number, needsAnchors: boolean) {
  let offset = 0;
  const headings: Destination[] = [];
  const anchors: PdfAnchor[] = [];
  const paragraphs = groups.map(group => {
    let text = "";
    let previous: TextItem | undefined;
    for (const run of group.runs) {
      const { item } = run;
      const trimmed = item.str.trim();
      const gap = previous && item.transform[4] - (previous.transform[4] + previous.width);
      if (previous && (previous.hasEOL || /\s$/u.test(previous.str) || /^\s/u.test(item.str) ||
        Math.abs(item.transform[5] - previous.transform[5]) > Math.max(2, item.height * 0.4) ||
        Number(gap) > Math.max(1, item.height * 0.13))) {
        text += " ";
      }
      if (needsAnchors) anchors.push({ start: offset + text.length, x: item.transform[4], y: item.transform[5] });
      text += trimmed;
      previous = item;
    }
    if (group.heading && text) headings.push({ unit: number, offset, label: text });
    offset += text.length + 2;
    return text;
  });
  const unit = { ...sourceUnit(`Page ${number + 1}`, paragraphs), headings: new Set(headings.map(item => item.offset)) };
  return { unit, headings, anchors };
}

async function bookmarks(pdf: PDFDocumentProxy, outline: Outline, anchors: PdfAnchor[][]) {
  const output: Destination[] = [];
  async function visit(items: Outline, depth = 0) {
    for (const item of items) {
      if (item.dest && item.title.trim()) {
        try {
          const explicit = typeof item.dest === "string" ? await pdf.getDestination(item.dest) : item.dest;
          if (explicit) {
            const [ref, type, ...coordinates] = explicit;
            const unit = typeof ref === "number" ? ref : await pdf.getPageIndex(ref);
            const mapped = anchors[unit];
            if (mapped) {
              const format = type?.name;
              const top = format === "XYZ" || format === "FitR" ? coordinates[format === "XYZ" ? 1 : 3] :
                format === "FitH" || format === "FitBH" ? coordinates[0] : undefined;
              const x = format === "XYZ" || format === "FitR" ? coordinates[0] : undefined;
              let offset = 0;
              if (Number.isFinite(top)) {
                let distance = Infinity;
                for (const run of mapped) {
                  const next = Math.abs(run.y - top) +
                    (Number.isFinite(x) ? Math.abs(run.x - x) * 0.35 : 0);
                  if (next < distance) { offset = run.start; distance = next; }
                }
              }
              output.push({ unit, offset, label: item.title.trim(), depth });
            }
          }
        } catch {
          // A broken outline entry does not invalidate other destinations.
        }
      }
      await visit(item.items, depth + 1);
    }
  }
  await visit(outline);
  return output;
}

export async function openPdf(bytes: ArrayBuffer): Promise<PdfBook> {
  const assets = new URL(import.meta.env.BASE_URL + "pdfjs/", location.href).href;
  const task = getDocument({
    data: new Uint8Array(bytes.slice(0)),
    enableXfa: false,
    stopAtErrors: true,
    useSystemFonts: true,
    cMapUrl: assets + "cmaps/",
    iccUrl: assets + "iccs/",
    standardFontDataUrl: assets + "standard_fonts/",
    wasmUrl: assets + "wasm/",
  });
  try {
    const pdf = await task.promise;
    const outline = await pdf.getOutline() ?? [];
    const units: PdfUnit[] = [];
    const anchors: PdfAnchor[][] = [];
    const headings: Destination[] = [];
    for (let index = 0; index < pdf.numPages; index++) {
      const page = await pdf.getPage(index + 1);
      const [content, tree] = await Promise.all([
        page.getTextContent({ includeMarkedContent: true }),
        page.getStructTree(),
      ]);
      const runs = textRuns(content);
      const tagged = tree && structureOrder(tree, runs);
      const ordered = tagged || geometricOrder(runs.filter(run => !run.artifact));
      if (!ordered) throw new Error(orderError);
      const data = pageText(ordered, index, outline.length > 0);
      units.push(data.unit);
      anchors.push(data.anchors);
      headings.push(...data.headings);
      page.cleanup();
    }

    if (!units.some(unit => unit.playable)) throw new Error(textError);
    const entries = await bookmarks(pdf, outline, anchors);
    const contents = [...entries, ...headings.filter(heading => !entries.some(entry =>
      entry.unit === heading.unit && entry.offset === heading.offset))];
    if (!contents.length) throw new Error(sectionError);
    if (contents.some(entry => !units[entry.unit].playable && !frontMatter.test(entry.label))) throw new Error(textError);
    if (!contents.some(entry => units[entry.unit].playable)) throw new Error(sectionError);
    const metadata = await pdf.getMetadata();
    const info = metadata.info as { Title?: string; Author?: string; Language?: string };
    const sample = units.map(unit => unit.text.slice(0, 200)).join("");
    return {
      format: "pdf", units, contents, main: contents.find(entry => chapterOne.test(entry.label)),
      title: info.Title || "Untitled PDF", author: info.Author || "",
      locale: readingLocale(info.Language, sample), dispose() {},
    };
  } finally {
    await task.destroy().catch(() => undefined);
  }
}
