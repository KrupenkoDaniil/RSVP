import { useVirtualizer } from "@tanstack/react-virtual";
import { Highlighter, StickyNote } from "lucide-react";
import { Fragment, memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { MouseEvent } from "react";
import { rangeKey } from "./annotations";
import type { Annotation, TextRange } from "./annotations";
import type { Book } from "./books/open";
import type { Destination } from "./books/model";
import type { PdfBook, PdfImage } from "./books/pdf";
import { blockAt, sentenceRanges } from "./positions";
import type { Location, Passage } from "./positions";
import type { Preferences } from "./preferences";
import { Dialog, IconButton } from "./ui";

type SelectionMode = Preferences["selectionMode"];

export function passageAt(book: Book, unit: number, offset: number, mode: SelectionMode) {
  const source = book.units[unit];
  const block = blockAt(source.playbackBlocks ?? source.blocks, offset);
  if (!block || (source.playbackBlocks && (offset < block.start || offset >= block.start + block.text.length))) return;
  if (mode === "paragraph") return { start: block.start, end: block.start + block.text.length };
  const sentences = sentenceRanges(block, book.locale);
  return sentences.find(range => range.end > offset) ?? sentences.at(-1);
}

function caretAt(x: number, y: number) {
  const point = document.caretPositionFromPoint?.(x, y);
  if (point) return { node: point.offsetNode, offset: point.offset };
  const range = document.caretRangeFromPoint?.(x, y);
  if (range) return { node: range.startContainer, offset: range.startOffset };
}

function sourcePoint(node: Node, offset: number, host: HTMLElement, boundary = false): Location | undefined {
  const element = (node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement)
    ?.closest<HTMLElement>("[data-source]");
  const unit = element?.closest<HTMLElement>("[data-unit]");
  if (!element || !unit || !host.contains(element)) return;
  const before = document.createRange();
  before.selectNodeContents(element);
  before.setEnd(node, offset);
  const trim = Number(element.dataset.trim ?? 0);
  return { unit: Number(unit.dataset.unit), offset: Number(element.dataset.source) +
    Math.min(Number(element.dataset.length) - (boundary ? 0 : 1), Math.max(0, before.toString().length - trim)) };
}

function nativeRange(host: HTMLElement) {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount || !selection.toString().trim()) return;
  const range = selection.getRangeAt(0);
  if (host.contains(range.startContainer) && host.contains(range.endContainer)) return range;
}

function textRange(host: HTMLElement, range: Range): TextRange | undefined {
  let start = sourcePoint(range.startContainer, range.startOffset, host, true);
  let end = sourcePoint(range.endContainer, range.endOffset, host, true);
  if (!start || !end) {
    const spans = Array.from(host.querySelectorAll<HTMLElement>("[data-source]")).filter(span => range.intersectsNode(span));
    const first = spans[0];
    const last = spans.at(-1);
    if (!start && first) start = sourcePoint(first, 0, host, true);
    if (!end && last) end = sourcePoint(last, last.childNodes.length, host, true);
  }
  if (start && end && (start.unit < end.unit || (start.unit === end.unit && start.offset < end.offset))) return { start, end };
}

function mappedText(host: HTMLElement, passage: Passage) {
  const matches: { range: Range; span: HTMLElement }[] = [];
  for (const span of host.querySelectorAll<HTMLElement>("[data-source]")) {
    const start = Number(span.dataset.source);
    const length = Number(span.dataset.length);
    const trim = Number(span.dataset.trim ?? 0);
    if (start >= passage.end) break;
    if (start + length <= passage.start || span.firstChild?.nodeType !== Node.TEXT_NODE) continue;
    const range = document.createRange();
    range.setStart(span.firstChild, trim + Math.max(0, passage.start - start));
    range.setEnd(span.firstChild, trim + Math.min(length, passage.end - start));
    matches.push({ range, span });
  }
  return matches;
}

function reveal(scroll: HTMLElement, target: Pick<DOMRect, "top" | "bottom">, align: "visible" | "start" | "center" = "visible") {
  const box = scroll.getBoundingClientRect();
  if (align === "center") {
    scroll.scrollTop += (target.top + target.bottom - box.top - box.bottom) / 2;
  } else if (align === "start" || target.top < box.top + 12 || target.bottom > box.bottom - 12) {
    scroll.scrollTop += target.top - box.top - 18;
  }
}

type ReadingImage = Omit<PdfImage, "beforeBlock"> & { src: string };
type ImagePreview = { blob: Blob; label: string };

function PdfImagePreview({ image, onClose }: { image: ImagePreview; onClose: () => void }) {
  const element = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(image.blob);
    element.current!.src = url;
    return () => URL.revokeObjectURL(url);
  }, [image]);
  return <Dialog title={image.label} className="pdf-image-preview" onClose={onClose} dismissOnBackdrop>
    <img ref={element} alt={image.label} />
  </Dialog>;
}

const PdfPageText = memo(function PdfPageText({ book, index, start, measure, onPreview }: {
  book: PdfBook; index: number; start: number; measure: (element: HTMLElement | null) => void;
  onPreview: (image: ImagePreview) => void;
}) {
  const page = book.units[index];
  const [images, setImages] = useState<Map<number, ReadingImage[]>>();
  useEffect(() => {
    const controller = new AbortController();
    const urls: string[] = [];
    void book.images(index, controller.signal).then(results => {
      if (controller.signal.aborted || !results.length) return;
      const groups = new Map<number, ReadingImage[]>();
      for (const { beforeBlock, ...image } of results) {
        const src = URL.createObjectURL(image.blob);
        urls.push(src);
        const group = groups.get(beforeBlock) ?? [];
        group.push({ ...image, src });
        groups.set(beforeBlock, group);
      }
      setImages(groups);
    }, () => undefined);
    return () => {
      controller.abort();
      urls.forEach(url => URL.revokeObjectURL(url));
    };
  }, [book, index]);
  const illustrations = (beforeBlock: number) => images?.get(beforeBlock)?.map(({ src, width, height, blob, diagram }) => {
    const label = `${diagram ? "Diagram" : "Illustration"} on page ${index + 1}`;
    return <button key={src} type="button" className="pdf-illustration" aria-label={`Preview ${label.toLowerCase()}`}
      onClick={() => onPreview({ blob, label })}>
      <img src={src} width={width} height={height} alt={label} decoding="async" draggable={false} />
    </button>;
  });
  return <article aria-label={page.label} className="pdf-text-page" data-index={index} data-unit={index}
    ref={measure} style={{ transform: `translateY(${start}px)` }}>
    <div className="pdf-page-label" aria-hidden="true">{page.label}</div>
    {page.blocks.map((block, position) => {
      const Block = page.headings.has(block.start) ? "h2" : "p";
      return <Fragment key={block.start}>
        {illustrations(position)}
        <Block><span data-source={block.start} data-length={block.text.length}>{block.text}</span></Block>
      </Fragment>;
    })}
    {illustrations(page.blocks.length)}
    {!page.playable && !page.playbackBlocks && !images?.size && <p className="muted">This page has no extractable text.</p>}
  </article>;
});

interface Navigation extends Location {
  anchor?: string;
  align?: "start" | "center";
  passage?: Passage;
}

export function SourceView({ book, unit, mode, active, navigation, following, annotations, onManualSelection,
  onHighlight, onNote, onSelection, onLink, onVisibleUnit }: {
  book: Book;
  unit: number;
  mode: SelectionMode;
  active?: { unit: number; passage: Passage };
  navigation: Navigation;
  following?: Navigation;
  annotations: Annotation[];
  onManualSelection: () => void;
  onHighlight: (range: TextRange, highlighted: boolean) => boolean;
  onNote: (range: TextRange) => void;
  onSelection: (unit: number, passage: Passage) => void;
  onLink: (href: string) => void;
  onVisibleUnit: (unit: number) => void;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const selecting = useRef(false);
  const pointer = useRef<{ x: number; y: number } | undefined>(undefined);
  const [selected, setSelected] = useState<{ range: TextRange; left: number; top: number }>();
  const [preview, setPreview] = useState<ImagePreview>();
  const pending = useRef<Navigation | undefined>(undefined);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [hasCentered, setHasCentered] = useState(false);
  const centering = following?.align === "center";
  const padding = centering || hasCentered ? Math.ceil(viewport.height / 2) : 0;
  const pdf = book.format === "pdf" ? book : undefined;
  const pages = useVirtualizer({
    count: pdf?.units.length ?? 0,
    enabled: Boolean(pdf),
    getScrollElement: () => scroll.current,
    estimateSize: index => 90 + book.units[index].blocks.reduce((height, block) =>
      height + 16 + Math.ceil(block.text.length / 47) * 30, 0),
    overscan: 2,
    paddingStart: padding,
    paddingEnd: padding,
  });
  const visiblePages = pages.getVirtualItems();
  const mountedPages = visiblePages.map(page => page.index).join(",");
  const scrollTop = pages.scrollOffset ?? 0;
  const atEnd = scrollTop > 0 && scrollTop + (pages.scrollRect?.height ?? 0) >= pages.getTotalSize() - 2;
  const visibleUnit = atEnd && pdf ? pdf.units.length - 1 : visiblePages.find(page => page.end > scrollTop + 1)?.index;

  useEffect(() => {
    if (visibleUnit !== undefined) onVisibleUnit(visibleUnit);
  }, [visibleUnit, onVisibleUnit]);

  useLayoutEffect(() => {
    const element = scroll.current!;
    const resize = () => setViewport({ width: element.clientWidth, height: element.clientHeight });
    const observer = new ResizeObserver(resize);
    resize();
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => { if (centering) setHasCentered(true); }, [centering]);

  useLayoutEffect(() => {
    if (book.format !== "epub") return;
    const container = host.current!.querySelector<HTMLElement>(".epub-text-host")!;
    const html = book.units[unit].html.cloneNode(true) as HTMLElement;
    html.className = "book-text";
    html.lang = book.locale;
    container.replaceChildren(html);
    const controller = new AbortController();
    html.querySelectorAll<HTMLImageElement>("img[data-book-image]").forEach(img => {
      img.loading = "lazy";
      void book.image(img.dataset.bookImage!).then(url => { if (!controller.signal.aborted && url) img.src = url; });
    });
    return () => controller.abort();
  }, [book, unit]);

  useLayoutEffect(() => { pending.current = following; }, [following, padding, viewport.width]);
  useLayoutEffect(() => { pending.current = navigation; }, [navigation]);
  useLayoutEffect(() => {
    const target = pending.current;
    if (!target) return;
    const container = scroll.current!;
    const page = host.current!.querySelector<HTMLElement>(`[data-unit="${target.unit}"]`);
    if (!page) {
      if (pdf) pages.scrollToIndex(target.unit, { align: "start" });
      return;
    }
    const anchor = target.anchor && page.querySelector<HTMLElement>("#" + CSS.escape(target.anchor));
    const position = mappedText(page, { start: target.offset, end: target.offset + 1 })[0]?.range.getClientRects()[0];
    let bounds: Pick<DOMRect, "top" | "bottom"> | undefined;
    if (target.passage) {
      for (const { range } of mappedText(page, target.passage)) {
        for (const rect of range.getClientRects()) {
          if (!rect.height) continue;
          bounds = bounds ? { top: Math.min(bounds.top, rect.top), bottom: Math.max(bounds.bottom, rect.bottom) } : rect;
        }
      }
      if (bounds && bounds.bottom - bounds.top > container.clientHeight) bounds = undefined;
    }
    if (target.align === "start" && !pdf && target.offset === 0 && !anchor) {
      container.scrollTop = padding;
    } else {
      const rect = (anchor || undefined)?.getBoundingClientRect() ?? bounds ?? position ?? page.getBoundingClientRect();
      reveal(container, rect, target.align);
    }
    pending.current = undefined;
  }, [navigation, following, mountedPages, pdf, pages, unit, padding, viewport.width]);

  useLayoutEffect(() => {
    if (!active) return;
    const section = host.current!.querySelector<HTMLElement>(`[data-unit="${active.unit}"]`);
    if (!section) return;
    const matches = mappedText(section, active.passage);
    if (globalThis.Highlight && CSS.highlights) {
      const highlight = new Highlight();
      matches.forEach(match => highlight.add(match.range));
      highlight.priority = 1;
      CSS.highlights.set("rsvp-passage", highlight);
      return () => { CSS.highlights.delete("rsvp-passage"); };
    }
    matches.forEach(({ span }) => span.classList.add("source-mark"));
    return () => { matches.forEach(({ span }) => span.classList.remove("source-mark")); };
  }, [active, mountedPages, unit, book]);

  useLayoutEffect(() => {
    if (!annotations.length) return;
    const saved: ReturnType<typeof mappedText> = [];
    const notes: ReturnType<typeof mappedText> = [];
    for (const section of host.current!.querySelectorAll<HTMLElement>("[data-unit]")) {
      const index = Number(section.dataset.unit);
      for (const { range, highlighted, note } of annotations) {
        if (index < range.start.unit || index > range.end.unit) continue;
        const matches = mappedText(section, {
          start: index === range.start.unit ? range.start.offset : 0,
          end: index === range.end.unit ? range.end.offset : book.units[index].text.length,
        });
        for (const match of matches) {
          if (highlighted) saved.push(match);
          if (note) notes.push(match);
        }
      }
    }
    if (globalThis.Highlight && CSS.highlights) {
      for (const [name, matches] of [["rsvp-saved", saved], ["rsvp-note", notes]] as const) {
        const highlight = new Highlight();
        matches.forEach(match => highlight.add(match.range));
        CSS.highlights.set(name, highlight);
      }
      return () => { CSS.highlights.delete("rsvp-saved"); CSS.highlights.delete("rsvp-note"); };
    }
    saved.forEach(({ span }) => span.classList.add("saved-mark"));
    notes.forEach(({ span }) => span.classList.add("note-mark"));
    return () => {
      saved.forEach(({ span }) => span.classList.remove("saved-mark"));
      notes.forEach(({ span }) => span.classList.remove("note-mark"));
    };
  }, [annotations, mountedPages, unit, book]);

  useEffect(() => {
    let frame = 0;
    let lastSelection = "";
    function refresh() {
      const range = nativeRange(host.current!);
      if (!range) { lastSelection = ""; setSelected(undefined); return; }
      const anchor = textRange(host.current!, range);
      const key = anchor && rangeKey(anchor);
      if (key && key !== lastSelection) { lastSelection = key; onManualSelection(); }
      if (selecting.current) return;
      const port = scroll.current!.getBoundingClientRect();
      const lines = Array.from(range.getClientRects()).filter(rect => rect.width > 0 &&
        rect.bottom > Math.max(0, port.top) && rect.top < Math.min(window.innerHeight, port.bottom));
      const cursor = pointer.current;
      const line = cursor
        ? lines.reduce<DOMRect | undefined>((closest, rect) => !closest ||
          Math.abs(cursor.y - (rect.top + rect.bottom) / 2) < Math.abs(cursor.y - (closest.top + closest.bottom) / 2)
          ? rect : closest, undefined) : lines.at(-1);
      if (!anchor || !line) { setSelected(undefined); return; }
      const width = 108;
      const x = cursor ? Math.max(line.left, Math.min(cursor.x, line.right)) : line.right;
      const left = Math.round(Math.max(8, Math.min(x - width / 2, window.innerWidth - width - 8)));
      const top = Math.round(line.bottom + 64 <= window.innerHeight ? line.bottom + 8 : Math.max(8, line.top - 64));
      setSelected(previous => previous?.left === left && previous.top === top &&
        rangeKey(previous.range) === rangeKey(anchor) ? previous : { range: anchor, left, top });
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(refresh);
    }
    function reposition() { if (lastSelection) schedule(); }
    function release(event: PointerEvent) {
      if (selecting.current || (event.target instanceof Node && host.current?.contains(event.target))) {
        selecting.current = false;
        pointer.current = event.pointerType === "touch" ? undefined : { x: event.clientX, y: event.clientY };
        schedule();
      }
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape" && !document.querySelector("dialog[open]") && nativeRange(host.current!)) {
        window.getSelection()?.removeAllRanges();
      }
    }
    document.addEventListener("selectionchange", schedule);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    window.addEventListener("scroll", reposition, true);
    window.addEventListener("resize", reposition);
    window.addEventListener("keydown", escape);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("selectionchange", schedule);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      window.removeEventListener("scroll", reposition, true);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("keydown", escape);
    };
  }, [onManualSelection]);

  function selectionPoint() {
    const range = nativeRange(host.current!);
    return range && textRange(host.current!, range)?.start;
  }

  function queue(point: Location | undefined) {
    if (!point || !book.units[point.unit].playable) return;
    const passage = passageAt(book, point.unit, point.offset, mode);
    if (passage) onSelection(point.unit, passage);
  }

  function choose(event: MouseEvent<HTMLDivElement>) {
    if (nativeRange(host.current!)) return;
    if ((event.target as Element).closest(".pdf-illustration")) return;
    const link = (event.target as Element).closest<HTMLAnchorElement>("[data-book-link]");
    if (link) { event.preventDefault(); onLink(link.dataset.bookLink!); return; }
    const caret = caretAt(event.clientX, event.clientY);
    queue(caret && sourcePoint(caret.node, caret.offset, host.current!));
  }

  function firstVisiblePoint() {
    const rectangle = scroll.current!.getBoundingClientRect();
    for (const span of host.current!.querySelectorAll<HTMLElement>("[data-source]")) {
      const line = Array.from(span.getClientRects()).find(box => box.bottom > rectangle.top + 1 && box.top < rectangle.bottom);
      if (line) {
        const point = caretAt(line.x + 2, Math.max(line.top + 2, rectangle.top + 2));
        return point && sourcePoint(point.node, point.offset, host.current!) || sourcePoint(span, 0, host.current!);
      }
    }
  }

  const currentAnnotation = selected && annotations.find(item => rangeKey(item.range) === rangeKey(selected.range));
  function dismissSelection() {
    window.getSelection()?.removeAllRanges();
    setSelected(undefined);
  }

  return <><div className="book-scroll" ref={scroll} role="region" aria-label="Book text" tabIndex={0}
    aria-keyshortcuts="Enter" aria-description="Press Enter to queue the selection or first visible passage."
    onPointerDown={event => {
      selecting.current = event.pointerType !== "touch";
      pointer.current = undefined;
      setSelected(undefined);
    }}
    onClick={choose} onKeyDown={event => {
      if (event.key !== "Enter" || event.target !== event.currentTarget) return;
      event.preventDefault();
      queue(selectionPoint() ?? firstVisiblePoint());
    }}>
    <div ref={host}>
      {pdf ? <div className="book-text pdf-text" lang={pdf.locale} style={{ height: pages.getTotalSize() }}>
        {visiblePages.map(page => <PdfPageText key={page.key} book={pdf}
          index={page.index} start={page.start} measure={pages.measureElement} onPreview={setPreview} />)}
      </div> : <div className="epub-text-host" data-unit={unit} style={{ paddingBlock: padding }} />}
    </div>
  </div>
  {preview && <PdfImagePreview image={preview} onClose={() => setPreview(undefined)} />}
  {selected && <div className="selection-actions" role="group" aria-label="Selected text actions"
    style={{ left: selected.left, top: selected.top }} onMouseDown={event => event.preventDefault()}>
    <IconButton icon={Highlighter} label={currentAnnotation?.highlighted ? "Remove highlight" : "Save highlight"} onClick={() => {
      if (onHighlight(selected.range, !currentAnnotation?.highlighted)) dismissSelection();
    }} />
    <IconButton icon={StickyNote} label={currentAnnotation?.note ? "Edit note" : "Add note"} onClick={() => {
      onNote(selected.range);
      dismissSelection();
    }} />
  </div>}
  </>;
}
