import { ArrowUpRight, BookOpen, Highlighter, NotebookPen, Pencil, Quote, StickyNote, Trash2 } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import type { Book } from "./books/open";
import { mappingVersion } from "./positions";
import type { Location } from "./positions";
import { Dialog, IconButton } from "./ui";

export interface TextRange {
  start: Location;
  end: Location;
}

export interface Annotation {
  range: TextRange;
  highlighted: boolean;
  note?: string;
}

export function rangeKey({ start, end }: TextRange) {
  return `${start.unit}:${start.offset}-${end.unit}:${end.offset}`;
}

function validRange(book: Book, { start, end }: TextRange) {
  return [start, end].every(point => Number.isInteger(point?.unit) && Number.isInteger(point?.offset) &&
    point.offset >= 0 && point.offset <= (book.units[point.unit]?.text.length ?? -1)) &&
    (start.unit < end.unit || (start.unit === end.unit && start.offset < end.offset));
}

export function excerpt(book: Book, { start, end }: TextRange) {
  let text = "";
  for (let unit = start.unit; unit <= end.unit && text.length < 181; unit++) {
    const from = unit === start.unit ? start.offset : 0;
    const to = unit === end.unit ? end.offset : book.units[unit].text.length;
    text += book.units[unit].text.slice(from, Math.min(to, from + 181 - text.length)) + " ";
  }
  text = text.replace(/\s+/gu, " ").trim();
  return text.length > 180 ? text.slice(0, 180).trimEnd() + "…" : text;
}

const annotationKey = (scope: string, sha256: string) => `rsvp-annotations:${scope}:${mappingVersion}:${sha256}`;

export function clearAnnotations(scope: string, sha256: string) {
  try { localStorage.removeItem(annotationKey(scope, sha256)); } catch { /* Storage can be disabled. */ }
}

export function useAnnotations(book: Book, scope: string) {
  const key = annotationKey(scope, book.sha256);
  const saved = useMemo(() => {
    if (book.format === "rsvp") return book.annotations;
    try {
      const values: Annotation[] = JSON.parse(localStorage.getItem(key) ?? "[]");
      return values.filter(item => item?.range && validRange(book, item.range) &&
        (item.highlighted === true || typeof item.note === "string"));
    } catch { return []; }
  }, [key, book]);
  const [edited, setEdited] = useState<{ key: string; values: Annotation[] }>();
  const values = edited?.key === key ? edited.values : saved;
  const [feedback, setFeedback] = useState("");

  function update(range: TextRange, patch: Partial<Omit<Annotation, "range">>, message: string) {
    if (book.format === "rsvp") { setFeedback("Could not edit this read-only preview."); return false; }
    const id = rangeKey(range);
    const previous = values.find(item => rangeKey(item.range) === id);
    const next = { range, highlighted: false, ...previous, ...patch };
    const entries = values.filter(item => rangeKey(item.range) !== id);
    if (next.highlighted || next.note) entries.push(next);
    entries.sort((first, second) => first.range.start.unit - second.range.start.unit ||
      first.range.start.offset - second.range.start.offset);
    try {
      localStorage.setItem(key, JSON.stringify(entries));
      setEdited({ key, values: entries });
      setFeedback(message);
      return true;
    } catch {
      setFeedback("Could not update annotations. Browser storage is unavailable.");
      return false;
    }
  }

  return { values, update, feedback };
}

const annotationTabs = [
  { id: "all", label: "All", icon: NotebookPen, empty: "No saved annotations", help: "Select text in the book to save a quote or add a note." },
  { id: "quotes", label: "Quotes", icon: Quote, empty: "No saved quotes", help: "Select text in the book and use the highlighter icon to save a quote." },
  { id: "notes", label: "Notes", icon: StickyNote, empty: "No notes yet", help: "Select text in the book and use the note icon to add a note." },
] as const;

export type AnnotationTab = typeof annotationTabs[number]["id"];

export function AnnotationsDialog({ book, entries, tab, selectTab, close, jump, edit, update }: {
  book: Book;
  entries: Annotation[];
  tab: AnnotationTab;
  selectTab: (tab: AnnotationTab) => void;
  close: () => void;
  jump: (range: TextRange) => void;
  edit: (range: TextRange) => void;
  update: ReturnType<typeof useAnnotations>["update"];
}) {
  const id = useId();
  const focus = useRef<HTMLButtonElement>(null);
  const tabStrip = useRef<HTMLDivElement>(null);
  const groups = { all: entries, quotes: entries.filter(item => item.highlighted), notes: entries.filter(item => item.note) };
  const tabs = <div className="annotation-tabs" role="tablist" aria-label="Annotation type" ref={tabStrip} onKeyDown={event => {
    const index = annotationTabs.findIndex(item => item.id === tab);
    const next = event.key === "Home" ? 0 : event.key === "End" ? annotationTabs.length - 1 :
      event.key === "ArrowRight" ? (index + 1) % annotationTabs.length :
      event.key === "ArrowLeft" ? (index + annotationTabs.length - 1) % annotationTabs.length : -1;
    if (next < 0) return;
    event.preventDefault();
    selectTab(annotationTabs[next].id);
    tabStrip.current?.querySelectorAll("button")[next]?.focus();
  }}>
    {annotationTabs.map(({ id: name, label, icon: Icon }) => <button key={name} type="button" role="tab"
      id={`${id}-${name}-tab`} aria-controls={`${id}-${name}-panel`} aria-selected={tab === name}
      tabIndex={tab === name ? 0 : -1} ref={tab === name ? focus : undefined} onClick={() => selectTab(name)}>
      <Icon size={16} aria-hidden="true" /><span>{label}</span><small aria-hidden="true">{groups[name].length}</small>
    </button>)}
  </div>;

  return <Dialog title="Highlights and notes" subtitle={book.title} className="annotation-library"
    toolbar={tabs} initialFocus={focus} onClose={close}>
    {annotationTabs.map(({ id: name, icon: Icon, empty, help }) => <section key={name} role="tabpanel"
      id={`${id}-${name}-panel`} aria-labelledby={`${id}-${name}-tab`} hidden={tab !== name}
      tabIndex={groups[name].length ? undefined : 0}>
      {tab === name && (groups[name].length === 0 ?
        <div className="annotation-empty"><Icon size={24} aria-hidden="true" /><h3>{empty}</h3><p>{help}</p></div> :
        <ul className="annotation-list">{groups[name].map(item => {
          const showNote = name !== "quotes" && item.note;
          const showHighlight = name !== "notes" && item.highlighted;
          const quote = excerpt(book, item.range);
          const source = book.units[item.range.start.unit].label;
          return <li className="annotation-entry" key={rangeKey(item.range)} data-highlighted={showHighlight || undefined}>
            <div className="annotation-main">
              <button type="button" className="annotation-quote" onClick={() => jump(item.range)}>
                <span className="annotation-excerpt">{quote}</span>
                <span className="annotation-source"><BookOpen size={14} aria-hidden="true" />
                  {source}<ArrowUpRight size={14} aria-hidden="true" /></span>
              </button>
              {showNote && <div className="annotation-note"><StickyNote size={16} aria-hidden="true" /><p>{item.note}</p></div>}
            </div>
            <div className="annotation-actions" role="group" aria-label="Annotation actions">
              {showHighlight && <IconButton icon={Highlighter} label="Remove highlight" className="annotation-marker" onClick={() =>
                update(item.range, { highlighted: false }, "Highlight removed.")} />}
              {showNote && <IconButton icon={Pencil} label="Edit note" onClick={() => edit(item.range)} />}
              {showNote && <IconButton icon={Trash2} label="Remove note" onClick={() =>
                update(item.range, { note: undefined }, "Note removed.")} />}
            </div>
          </li>;
        })}</ul>)}
    </section>)}
  </Dialog>;
}

export function NoteEditor({ quote, note, close, save }: {
  quote: string; note?: string; close: () => void; save: (value: string) => boolean;
}) {
  const [text, setText] = useState(note ?? "");
  const [failed, setFailed] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  return <Dialog title={note ? "Edit note" : "Add note"} onClose={close} initialFocus={field}>
    <blockquote className="note-quote">{quote}</blockquote>
    <form className="fields" onSubmit={event => {
      event.preventDefault();
      if (!text.trim()) return;
      if (save(text.trim())) close();
      else setFailed(true);
    }}>
      <label>Note<textarea ref={field} rows={4} maxLength={2000} value={text} onChange={event =>
        setText(event.target.value)} required /></label>
      {failed && <p role="alert">Could not save the note in this browser.</p>}
      <button className="button" type="submit" disabled={!text.trim()}>Save note</button>
    </form>
  </Dialog>;
}
