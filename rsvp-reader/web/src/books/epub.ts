import epub from "epubjs";
import type { Book } from "epubjs";
import type { NavItem } from "epubjs/types/navigation";
import DOMPurify from "dompurify";
import { readingLocale, sourceUnit } from "./model";
import type { Destination, DocumentBook, SourceUnit } from "./model";

interface EpubUnit extends SourceUnit {
  html: HTMLElement;
  url: string;
}
export interface EpubBook extends DocumentBook<EpubUnit> {
  format: "epub";
  image(path: string): Promise<string | undefined>;
  destination(path: string): Destination | undefined;
}

const safeOrigin = "https://epub.invalid";
const raster = new Map([
  ["png", "image/png"], ["jpeg", "image/jpeg"], ["jpg", "image/jpeg"],
  ["gif", "image/gif"], ["webp", "image/webp"], ["avif", "image/avif"],
]);
const blockTags = "p,h1,h2,h3,h4,h5,h6,li,dt,dd,pre,figcaption,td,th,blockquote,div,section,article,aside";

function internal(path: string, base = "/") {
  try {
    const absolute = new URL(path, new URL(base, safeOrigin));
    return absolute.origin === safeOrigin ? absolute : undefined;
  } catch {
    return undefined;
  }
}

function approvedImage(path: string, base: string) {
  const url = internal(path, base);
  return url && raster.has(url.pathname.split(".").at(-1)?.toLowerCase() ?? "") ? url.pathname : undefined;
}

function safeMarkup(source: Element, path: string) {
  const clean = source.cloneNode(true) as Element;
  clean.querySelectorAll("svg image").forEach(image => {
    const path = image.getAttribute("href") ?? image.getAttribute("xlink:href");
    if (!path) return;
    const replacement = clean.ownerDocument.createElement("img");
    replacement.setAttribute("src", path);
    replacement.setAttribute("alt", image.closest("svg")?.querySelector("title")?.textContent ?? "Illustration");
    image.closest("svg")?.replaceWith(replacement);
  });
  clean.querySelectorAll("img, a").forEach(element => {
    if (element.localName === "img") {
      const file = approvedImage(element.getAttribute("src") ?? "", path);
      if (file) element.setAttribute("data-book-image", file);
      element.removeAttribute("src");
      element.removeAttribute("srcset");
    } else {
      const link = element.getAttribute("href");
      if (link) {
        const resolved = internal(link, path);
        if (resolved) element.setAttribute("data-book-link", resolved.pathname + resolved.hash);
      }
      element.removeAttribute("href");
    }
  });
  const html = document.createElement("article");
  const fragment = DOMPurify.sanitize(clean.innerHTML, {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: [
      "a", "abbr", "article", "aside", "b", "blockquote", "br", "caption", "cite", "code", "dd",
      "div", "dl", "dt", "em", "figcaption", "figure", "h1", "h2", "h3", "h4", "h5", "h6", "hr",
      "i", "img", "li", "main", "ol", "p", "pre", "q", "s", "section", "small", "span", "strong",
      "sub", "sup", "table", "tbody", "td", "th", "thead", "tr", "u", "ul",
    ],
    ALLOWED_ATTR: ["id", "alt", "lang", "title", "colspan", "rowspan"],
    ALLOW_DATA_ATTR: false,
    ADD_ATTR: ["data-book-image", "data-book-link"],
  });
  if (fragment) html.append(fragment);
  html.querySelectorAll<HTMLAnchorElement>("a[data-book-link]").forEach(link => {
    link.href = "#";
  });
  return html;
}

function makeUnit(html: HTMLElement, label: string, url: string, linear: boolean): EpubUnit {
  const walker = document.createTreeWalker(html, NodeFilter.SHOW_TEXT);
  const groups: { nodes: Text[]; container: HTMLElement }[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const container = (node.parentElement?.closest(blockTags) ?? html) as HTMLElement;
    const last = groups.at(-1);
    if (last?.container === container) last.nodes.push(node);
    else groups.push({ nodes: [node], container });
  }

  const passages = groups.map(({ nodes }) => {
    const combined = nodes.map(node => node.data).join("");
    const lead = combined.length - combined.trimStart().length;
    const end = combined.trimEnd().length;
    return { nodes, lead, end, text: combined.slice(lead, end) };
  }).filter(group => group.text.length);
  const unit = sourceUnit(label, passages.map(group => group.text));
  passages.forEach(({ nodes, lead, end }, index) => {
    let cursor = 0;
    for (const node of nodes) {
      const start = Math.max(cursor, lead);
      const stop = Math.min(cursor + node.length, end);
      if (start < stop) {
        const span = document.createElement("span");
        span.dataset.source = String(unit.blocks[index].start + start - lead);
        span.dataset.trim = String(start - cursor);
        span.dataset.length = String(stop - start);
        node.replaceWith(span);
        span.append(node);
      }
      cursor += node.length;
    }
  });
  return { ...unit, html, url, linear };
}

function epubDestination(units: EpubUnit[], path: string, label: string, depth = 0): Destination | undefined {
  const url = internal(path);
  if (!url) return;
  const unit = units.findIndex(item => item.url === url.pathname);
  if (unit < 0) return;
  let anchor: string | undefined;
  let offset = 0;
  if (url.hash) {
    try { anchor = decodeURIComponent(url.hash.slice(1)); } catch { return; }
    const target = units[unit].html.querySelector("#" + CSS.escape(anchor));
    if (!target) return;
    const first = target.closest<HTMLElement>("[data-source]") ??
      target.querySelector<HTMLElement>("[data-source]") ??
      [...units[unit].html.querySelectorAll<HTMLElement>("[data-source]")].find(candidate =>
        Boolean(target.compareDocumentPosition(candidate) & Node.DOCUMENT_POSITION_FOLLOWING));
    offset = Number(first?.dataset.source ?? 0);
  }
  return { unit, offset, label, anchor, depth };
}

export async function openEpub(bytes: ArrayBuffer): Promise<EpubBook> {
  const book = epub({ replacements: "none", requestMethod: async () => {
    throw new Error("External EPUB resources are disabled.");
  } });
  book.load = async resource => {
    const url = internal(book.resolve(resource));
    if (!url) throw new Error("External EPUB resources are disabled.");
    const markup = await book.archive.request(url.pathname, "text") as string;
    const xml = new DOMParser().parseFromString(markup, "application/xml");
    if (xml.querySelector("parsererror")) throw new Error("An EPUB content document contains invalid XML.");
    return xml;
  };
  const images = new Map<string, Promise<string | undefined>>();
  let disposed = false;
  function dispose() {
    disposed = true;
    images.forEach(pending => void pending.then(url => { if (url) URL.revokeObjectURL(url); }));
    images.clear();
    book.destroy();
  }
  try {
    await (book as Book).open(bytes, "binary");
    const [navigation, metadata] = await Promise.all([book.loaded.navigation, book.loaded.metadata]);
    const packagePath = internal(book.path.toString())?.pathname;
    if (!packagePath) throw new Error("The EPUB package points outside the book.");
    const packageDocument = await book.archive.request(packagePath, "xml") as Document;
    if (!packageDocument.documentElement.getAttribute("version")?.startsWith("3.")) {
      throw new Error("This book needs a readable EPUB 3 package.");
    }
    if (metadata.layout === "pre-paginated") throw new Error("This EPUB uses fixed pages. Open a reflowable EPUB 3.");
    const units: EpubUnit[] = [];
    for (let index = 0, section = book.section(0); section; section = book.section(++index)) {
      if (section.linear && section.properties.includes("rendition:layout-pre-paginated")) {
        throw new Error("This EPUB uses fixed pages. Open a reflowable EPUB 3.");
      }
      const path = internal(section.url)?.pathname;
      if (!path) throw new Error("The EPUB spine points outside the book.");
      const markup = await section.render(book.load.bind(book));
      const body = new DOMParser().parseFromString(markup, "application/xml").querySelector("body");
      if (!body) throw new Error("An EPUB spine item has no readable content document.");
      const html = safeMarkup(body, path);
      const label = html.querySelector("h1,h2,h3,h4,h5,h6")?.textContent?.trim() || `Section ${index + 1}`;
      units.push(makeUnit(html, label, path, section.linear));
      section.unload();
    }
    const bookNav = book.packaging.navPath && internal(book.packaging.navPath, packagePath)?.pathname;
    const resolve = (href: string, label: string, depth = 0) => {
      const target = internal(href, bookNav || packagePath);
      return target && epubDestination(units, target.pathname + target.hash, label, depth);
    };
    const contents: Destination[] = [];
    function walk(items: NavItem[], depth = 0) {
      for (const item of items) {
        const destination = resolve(item.href, item.label.trim(), depth);
        if (destination && destination.label) contents.push(destination);
        walk(item.subitems ?? [], depth + 1);
      }
    }
    if (bookNav) walk(navigation.toc);
    if (!contents.length || !contents.some(item => units[item.unit].playable)) {
      if (units.some(unit => unit.playable && unit.linear)) {
        throw new Error("This EPUB is missing usable chapter destinations in its table of contents.");
      }
    }
    if (!units.some(unit => unit.playable && unit.linear)) {
      throw new Error("This EPUB has no extractable text in its reading spine.");
    }
    const landmark = navigation.landmark("bodymatter");
    const main = landmark?.href ? resolve(landmark.href, "Start of text") : undefined;

    function image(path: string) {
      const type = raster.get(path.split(".").at(-1)?.toLowerCase() ?? "");
      if (disposed || !type) return Promise.resolve(undefined);
      if (!images.has(path)) {
        images.set(path, Promise.resolve().then(async () => {
          const blob = await book.archive.getBlob(path, type);
          return disposed ? undefined : URL.createObjectURL(blob);
        }).catch(() => undefined));
      }
      return images.get(path)!;
    }
    const sample = units.map(unit => unit.text.slice(0, 200)).join("");
    return {
      format: "epub", title: metadata.title || "Untitled EPUB", author: metadata.creator || "",
      locale: readingLocale(metadata.language, sample), units, contents, main, image, dispose,
      destination: path => epubDestination(units, path, ""),
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
