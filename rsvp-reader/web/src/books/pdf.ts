import { AnnotationMode, getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { StructTreeNode, TextContent, TextItem } from "pdfjs-dist/types/src/display/api";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { Block } from "../positions";
import { readingLocale, sourceUnit } from "./model";
import type { Destination, DocumentBook, SourceUnit } from "./model";
import { trackPdfFigures } from "./pdfFigures";

GlobalWorkerOptions.workerSrc = worker;

type Run = { item: TextItem; index: number; tag?: string; artifact?: boolean; figure?: boolean };
type PdfGroup = { runs: Run[]; heading?: boolean };
type PdfAnchor = { start: number; x: number; y: number };
type Bounds = [number, number, number, number];
type Outline = NonNullable<Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>>;

export type PdfImage = { blob: Blob; width: number; height: number; beforeBlock: number; diagram: boolean };

export interface PdfUnit extends SourceUnit {
  headings: Set<number>;
  blockBounds: Bounds[];
}

export interface PdfBook extends DocumentBook<PdfUnit> {
  format: "pdf";
  images(index: number, signal: AbortSignal): Promise<PdfImage[]>;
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
  const active: { id?: string; artifact?: boolean; figure?: boolean }[] = [];
  let index = 0;
  for (const item of content.items) {
    if ("str" in item) {
      const tag = active.findLast(value => value.id)?.id;
      const { artifact, figure } = active.at(-1) ?? {};
      if (item.str.trim()) runs.push({ item, index, tag, artifact, figure });
      index++;
    } else if (item.type === "endMarkedContent") {
      active.pop();
    } else {
      const parent = active.at(-1);
      const tag = "tag" in item ? item.tag : undefined;
      active.push({ id: item.id, artifact: parent?.artifact || tag === "Artifact",
        figure: parent?.figure || tag === "Figure" });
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
  const blockBounds: Bounds[] = [];
  const playbackBlocks: Block[] = [];
  let hasFigureText = false;
  const paragraphs = groups.map(group => {
    let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity;
    let text = "";
    let proseStart = 0;
    function addProse() {
      const slice = text.slice(proseStart);
      const prose = slice.trimStart();
      if (prose) playbackBlocks.push({ text: prose, start: offset + proseStart + slice.length - prose.length });
    }
    let previous: TextItem | undefined;
    for (const run of group.runs) {
      const { item } = run;
      const x = item.transform[4], y = item.transform[5];
      left = Math.min(left, x);
      bottom = Math.min(bottom, y);
      right = Math.max(right, x + item.width);
      top = Math.max(top, y + item.height);
      const trimmed = item.str.trim();
      const gap = previous && item.transform[4] - (previous.transform[4] + previous.width);
      if (previous && (previous.hasEOL || /\s$/u.test(previous.str) || /^\s/u.test(item.str) ||
        Math.abs(item.transform[5] - previous.transform[5]) > Math.max(2, item.height * 0.4) ||
        Number(gap) > Math.max(1, item.height * 0.13))) {
        text += " ";
      }
      if (needsAnchors) anchors.push({ start: offset + text.length, x: item.transform[4], y: item.transform[5] });
      if (run.figure) { hasFigureText = true; addProse(); }
      text += trimmed;
      if (run.figure) proseStart = text.length;
      previous = item;
    }
    addProse();
    if (group.heading && text) headings.push({ unit: number, offset, label: text });
    blockBounds.push([left, bottom, right, top]);
    offset += text.length + 2;
    return text;
  });
  const unit = { ...sourceUnit(`Page ${number + 1}`, paragraphs), blockBounds,
    headings: new Set(headings.map(item => item.offset)) };
  if (hasFigureText) {
    // Keep the original text offsets for saved positions and annotations.
    const playable = playbackBlocks.some(block => /[\p{L}\p{N}]/u.test(block.text));
    return { unit: { ...unit, playbackBlocks, playable }, headings, anchors };
  }
  return { unit, headings, anchors };
}

async function pageImages(pdf: PDFDocumentProxy, index: number, unit: PdfUnit, signal: AbortSignal) {
  const page = await pdf.getPage(index + 1);
  if (signal.aborted) return [];
  const size = page.getViewport({ scale: 1 });
  const scale = Math.min(2, 1600 / Math.max(size.width, size.height));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const figures = trackPdfFigures();
  const render = page.render({ canvas, viewport, recordImages: true, recordOperations: true,
    operationsFilter: figures.filter, annotationMode: AnnotationMode.DISABLE });
  const cancel = () => render.cancel();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    await render.promise;
    // PDF.js reports three normalized corners for each tracked image.
    const coordinates: ArrayLike<number> | null = page.imageCoordinates;
    const positions = unit.blockBounds.map(([left, bottom, right, top]) => {
      const [x1, y1] = viewport.convertToViewportPoint(left, bottom);
      const [x2, y2] = viewport.convertToViewportPoint(right, top);
      return { left: Math.min(x1, x2), right: Math.max(x1, x2), top: Math.min(y1, y2), bottom: Math.max(y1, y2) };
    });
    const regions = figures.regions(page.recordedBBoxes, canvas.width, canvas.height, scale, unit.playable);
    const illustrated = [...regions];
    for (let i = 0; coordinates && i + 5 < coordinates.length; i += 6) {
      const x1 = coordinates[i], y1 = coordinates[i + 1];
      const x2 = coordinates[i + 2], y2 = coordinates[i + 3];
      const x3 = coordinates[i + 4], y3 = coordinates[i + 5];
      const x4 = x2 + x3 - x1, y4 = y2 + y3 - y1;
      const left = Math.min(x1, x2, x3, x4) * canvas.width;
      const top = Math.min(y1, y2, y3, y4) * canvas.height;
      const right = Math.max(x1, x2, x3, x4) * canvas.width;
      const bottom = Math.max(y1, y2, y3, y4) * canvas.height;
      const contained = regions.some(({ bounds }) => left >= bounds[0] - 2 && top >= bounds[1] - 2 &&
        right <= bounds[2] + 2 && bottom <= bounds[3] + 2);
      if (!contained) illustrated.push({ bounds: [left, top, right, bottom], diagram: false });
    }
    const crops = [];
    for (const { bounds: [left, top, right, bottom], diagram } of illustrated) {
      const pad = diagram ? 2 : 0;
      const x = Math.max(0, Math.floor(left - pad));
      const y = Math.max(0, Math.floor(top - pad));
      const w = Math.min(canvas.width, Math.ceil(right + pad)) - x;
      const h = Math.min(canvas.height, Math.ceil(bottom + pad)) - y;
      if (!(w > 0 && h > 0)) continue;
      let beforeBlock = 0;
      let nearest = Infinity;
      positions.forEach(({ left, right, top, bottom }, block) => {
        const horizontalGap = Math.max(0, left - (x + w), x - right);
        const above = y + h / 2 < (top + bottom) / 2;
        const distance = horizontalGap + Math.abs(above ? y + h - top : y - bottom);
        if (distance < nearest) {
          nearest = distance;
          beforeBlock = above ? block : block + 1;
        }
      });
      crops.push({ x, y, w, h, beforeBlock, diagram });
    }
    crops.sort((a, b) => a.beforeBlock - b.beforeBlock || a.y - b.y || a.x - b.x);
    const imageCanvas = document.createElement("canvas");
    const context = imageCanvas.getContext("2d");
    const images: PdfImage[] = [];
    for (const { x, y, w, h, beforeBlock, diagram } of crops) {
      if (!context || signal.aborted) break;
      imageCanvas.width = w;
      imageCanvas.height = h;
      context.drawImage(canvas, x, y, w, h, 0, 0, w, h);
      const blob = await new Promise<Blob | null>(resolve => imageCanvas.toBlob(resolve));
      if (blob) images.push({ blob, beforeBlock, diagram, width: Math.max(1, Math.round(w / scale)),
        height: Math.max(1, Math.round(h / scale)) });
    }
    imageCanvas.width = 0;
    return images;
  } finally {
    signal.removeEventListener("abort", cancel);
    canvas.width = 0;
    page.cleanup();
  }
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
      locale: readingLocale(info.Language, sample),
      images: (index, signal) => pageImages(pdf, index, units[index], signal),
      dispose() { void task.destroy().catch(() => undefined); },
    };
  } catch (error) {
    await task.destroy().catch(() => undefined);
    throw error;
  }
}
