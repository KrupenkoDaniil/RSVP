import { continuous } from "./copy";
import { check } from "./archive";
import type { Copy, Point, readSnapshot } from "./copy";
import { sourceUnit } from "./model";
import type { Book } from "./open";

// The pilot renders one continuous text unit. Only this adapter translates block offsets.
export function copyView(copy: Copy, data: ReturnType<typeof readSnapshot>) {
  const { info, blocks, record } = copy;
  check(data.bookId === record.bookId && data.currentCopySha256 === record.copySha256);
  const p = data.progress.position;
  if (p?.placement === "review") throw new Error("Passage needs review. Open the earlier copy to resume.");
  if (p?.kind === "formula") throw new Error("Formula bookmarks require formula playback.");
  const unit = sourceUnit(info.title, blocks.map(b => b.text));
  function locate(p: Point) {
    return { unit: 0, offset: unit.blocks[p.block].start + p.offset };
  }
  const html = document.createElement("div");
  const tags = { bold: "strong", italic: "em", code: "code", sub: "sub", sup: "sup", link: "a", footnoteRef: "a", math: "span" };
  function image(asset: string, alt: string) {
    const img = document.createElement("img");
    img.alt = alt;
    img.dataset.bookImage = asset;
    return img;
  }
  for (const b of blocks) {
    const node = document.createElement(b.level ? "h" + b.level : "p");
    if (b.asset) node.append(image(b.asset, b.alt ?? b.kind));
    const cuts = new Set([0, b.text.length, ...b.figures.map(f => f.offset), ...b.spans.flatMap(s => [s.start, s.end])]);
    const ordered = [...cuts].sort((a, b) => a - b);
    for (const [index, start] of ordered.entries()) {
      for (const f of b.figures.filter(f => f.offset === start)) {
        node.append(image(f.asset, f.alt));
      }
      if (start === b.text.length) break;
      const end = ordered[index + 1];
      let parent = node;
      let replaced = false;
      for (const s of b.spans.filter(s => s.start <= start && s.end >= end)) {
        if (s.asset) {
          if (s.start === start) parent.append(image(s.asset, s.alt ?? b.text.slice(s.start, s.end)));
          replaced = true;
        }
        const style = document.createElement(tags[s.kind]);
        if (s.target) {
          style.setAttribute("href", "#");
          style.dataset.bookLink = String(locate(s.target).offset);
        }
        if (s.href) {
          style.setAttribute("href", s.href);
          style.setAttribute("target", "_blank");
          style.setAttribute("rel", "noopener noreferrer");
        }
        parent.append(style);
        parent = style;
      }
      const span = document.createElement("span");
      span.dataset.source = String(unit.blocks[b.id].start + start);
      span.dataset.length = String(end - start);
      if (replaced) span.className = "sr-only";
      span.textContent = b.text.slice(start, end);
      parent.append(span);
    }
    html.append(node);
  }
  const urls = new Map<string, string>();
  const book: Book = {
    format: "rsvp", name: "book.rsvp", sha256: record.copySha256, title: info.title,
    author: info.author, locale: info.language,
    units: [{ ...unit, html, url: "", playbackBlocks: unit.blocks.filter((_, i) =>
      continuous(blocks[i])) }],
    main: { ...locate(info.start), label: info.title },
    contents: info.contents.map(c => ({ ...locate(c.at), label: c.label, depth: c.depth })),
    annotations: data.annotations.filter(a => a.copySha256 === record.copySha256).map(a => ({
      range: { start: locate(a.start), end: locate(a.end) }, highlighted: a.kind === "highlight", note: a.comment,
    })),
    destination: path => ({ unit: 0, offset: Number(path), label: "" }),
    async image(path) {
      if (!urls.has(path)) urls.set(path, URL.createObjectURL(copy.assets.get(path)!));
      return urls.get(path);
    },
    dispose() { urls.forEach(url => URL.revokeObjectURL(url)); },
  };
  return { book, initial: locate(p ?? info.start) };
}
