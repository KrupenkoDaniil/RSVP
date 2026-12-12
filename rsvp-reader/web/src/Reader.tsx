import {
  ArrowLeft, ArrowRight, BookOpen, ChevronsLeft, ChevronsRight, Crosshair,
  List, NotebookPen, Pause, Play, RotateCcw, Settings2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties } from "react";
import { AnnotationsDialog, excerpt, NoteEditor, rangeKey, useAnnotations } from "./annotations";
import type { AnnotationTab, TextRange } from "./annotations";
import type { Destination } from "./books/model";
import { blockAt } from "./positions";
import type { Passage } from "./positions";
import { paceOptions, stepPace } from "./preferences";
import type { Preferences } from "./preferences";
import type { ReaderSession } from "./session";
import { ReaderSettings } from "./ReaderSettings";
import { SourceView } from "./SourceView";
import { Dialog, IconButton } from "./ui";

function Playback({ session, preferences, change, settings, toggle }: {
  session: ReaderSession; preferences: Preferences; change: (value: Partial<Preferences>) => void;
  settings: () => void; toggle: () => void;
}) {
  const frame = useSyncExternalStore(session.subscribe, session.getFrame);
  const word = session.word;
  const stage = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [context] = useState(() => document.createElement("canvas").getContext("2d"));
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(stage.current!);
    return () => observer.disconnect();
  }, []);
  let wordSize = preferences.wordSize;
  let orp = preferences.alignment === "orp" && Boolean(word);
  const scaleToFit = preferences.layout === "side";
  if (word && width && context && (orp || scaleToFit)) {
    context.font = `650 ${wordSize}px "Segoe UI", sans-serif`;
    // Keep 12px of space on each side plus 1px for rounding.
    const availableWidth = Math.max(1, width - 26);
    const requiredWidth = orp
      ? context.measureText(word.pivot).width + 2 * Math.max(
        context.measureText(word.prefix).width, context.measureText(word.suffix).width)
      : context.measureText(word.text).width;
    if (requiredWidth > availableWidth) {
      if (scaleToFit) wordSize *= availableWidth / requiredWidth;
      else orp = false;
    }
  }
  const action = frame.state === "playing" ? "Pause" : frame.state === "finished" ? "Replay" : "Play";

  return <section className="playback-panel panel" aria-label="Playback">
    <header className="panel-title"><h2>Playback</h2>
      <IconButton icon={Settings2} label="Reader settings" onClick={settings} />
    </header>
    <div ref={stage} className="stage" data-orp={orp} style={{ "--word-size": `${wordSize}px` } as CSSProperties}>
      {word ? <div className={`word ${orp ? "orp" : "centered"}`} data-testid="current-word" aria-label={word.text}>
        {orp ? <><span>{word.prefix}</span><span className="pivot">{word.pivot}</span><span>{word.suffix}</span></> : word.text}
      </div> : <p className="stage-empty">Choose a passage to begin.</p>}
    </div>
    <div className="player-bottom">
      <div className="transport">
        <div className="transport-controls" role="group" aria-label="Playback controls">
          <IconButton icon={ChevronsLeft} label="Previous sentence" aria-keyshortcuts="Shift+ArrowLeft Shift+ArrowUp" onClick={() => session.step(-1, true)} />
          <IconButton icon={ArrowLeft} label="Previous word" aria-keyshortcuts="ArrowLeft ArrowUp" onClick={() => session.step(-1, false)} />
          <IconButton icon={frame.state === "playing" ? Pause : frame.state === "finished" ? RotateCcw : Play}
            label={action} className="play-button" aria-keyshortcuts="Space" onClick={toggle} />
          <IconButton icon={ArrowRight} label="Next word" aria-keyshortcuts="ArrowRight ArrowDown" onClick={() => session.step(1, false)} />
          <IconButton icon={ChevronsRight} label="Next sentence" aria-keyshortcuts="Shift+ArrowRight Shift+ArrowDown" onClick={() => session.step(1, true)} />
        </div>
        <select className="pace-field" aria-label="Pace" aria-keyshortcuts="Shift+. Shift+," value={preferences.wpm}
          onChange={event => change({ wpm: Number(event.target.value) })}>
          {[...new Set([...paceOptions, preferences.wpm])].sort((a, b) => a - b).map(pace =>
            <option key={pace} value={pace}>{pace} WPM</option>)}
        </select>
      </div>
      <div className="progress-row">
        <input type="range" aria-label="Reading position" min={0} max={Math.max(0, session.count - 1)}
          value={Math.max(0, frame.index)} disabled={session.count < 2}
          onChange={event => session.seek(Number(event.target.value))} />
        <span>{frame.index + 1} / {session.count}</span>
      </div>
    </div>
  </section>;
}

export function Reader({ session, preferences, change, annotationScope, showAnnotations }: {
  session: ReaderSession; preferences: Preferences; change: (value: Partial<Preferences>) => void; annotationScope: string;
  showAnnotations?: boolean;
}) {
  const { book } = session;
  const workspace = useRef<HTMLElement>(null);
  useSyncExternalStore(session.subscribe, session.getSentence);
  const playing = useSyncExternalStore(session.subscribe, session.getPlaying);
  const [view, setView] = useState<Destination>(() => ({
    ...(session.current ?? { unit: session.activeUnit, offset: 0 }), label: "",
  }));
  const [navigation, setNavigation] = useState<Destination & { align?: "start" }>(view);
  const [visiblePdfUnit, setVisiblePdfUnit] = useState(view.unit);
  const [dialog, setDialog] = useState<"contents" | "settings" | "annotations" | undefined>(showAnnotations ? "annotations" : undefined);
  const [noteTarget, setNoteTarget] = useState<TextRange>();
  const [annotationTab, setAnnotationTab] = useState<AnnotationTab>("all");
  const annotations = useAnnotations(book, annotationScope);
  const [browsing, setBrowsing] = useState(false);
  const mode = preferences.selectionMode;
  const following = preferences.follow && !browsing;
  const activeUnit = session.activeUnit;
  const shownUnit = book.format === "pdf" ? visiblePdfUnit : following ? activeUnit : view.unit;
  const sentence = session.sentence;
  const paragraph = sentence && mode === "paragraph" ? blockAt(book.units[activeUnit].blocks, sentence.start) : undefined;
  const passage = useMemo(() => paragraph
    ? { start: paragraph.start, end: paragraph.start + paragraph.text.length } : undefined, [paragraph]) ?? sentence;
  const active = useMemo(() => passage && { unit: activeUnit, passage }, [passage, activeUnit]);
  const followTarget = useMemo(() => following && sentence
    ? { unit: activeUnit, offset: sentence.start, align: playing ? "center" as const : undefined,
      passage: playing ? passage : undefined } : undefined, [following, activeUnit, sentence, playing, passage]);
  const sectionLabel = (shownUnit === view.unit && view.label) || (book.format === "epub" ? book.units[shownUnit].label : "");
  const subtitle = [book.author, sectionLabel].filter(Boolean).join(" · ");

  useEffect(() => { if (showAnnotations) setDialog("annotations"); }, [showAnnotations]);

  function navigate(destination: Destination) {
    setView(destination);
    setBrowsing(true);
    setNavigation({ ...destination, align: "start" });
    setDialog(undefined);
  }

  function jump() {
    const current = session.current;
    if (!current) return;
    const destination = { ...current, label: "" };
    setView(destination);
    setBrowsing(false);
    if (!playing || !preferences.follow) setNavigation(destination);
  }

  function select(unit: number, passage: Passage) {
    const destination = { unit, offset: passage.start, label: unit === view.unit ? view.label : "" };
    setView(destination);
    setBrowsing(false);
    session.cue(destination);
  }

  function changeFollow(enabled: boolean) {
    if (!enabled && following) setView({ unit: shownUnit, offset: 0, label: sectionLabel });
    if (enabled) setBrowsing(false);
    change({ follow: enabled });
  }

  const toggle = useCallback(() => {
    if (!session.getPlaying() && preferences.follow) setBrowsing(false);
    session.toggle();
  }, [preferences.follow, session]);

  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.key === "Tab") { workspace.current?.setAttribute("data-tab-focus", ""); return; }
      const arrows = ["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"];
      const faster = event.shiftKey && (event.key === ">" || event.code === "Period");
      const slower = event.shiftKey && (event.key === "<" || event.code === "Comma");
      if (!faster && !slower && event.code !== "Space" && !arrows.includes(event.key)) return;
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey ||
        document.querySelector("dialog[open]")) return;
      const target = event.target instanceof Element ? event.target : undefined;
      if (target?.closest("textarea,input:not([type=range]),[contenteditable=true]")) return;
      if (event.code === "Space" && target?.closest(".pdf-illustration")) return;
      event.preventDefault();
      if (event.code === "Space") { if (!event.repeat) toggle(); }
      else if (faster || slower) {
        const wpm = stepPace(preferences.wpm, faster ? 1 : -1);
        if (wpm !== preferences.wpm) change({ wpm });
      }
      else session.step(event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1, event.shiftKey);
    }
    function pointer() { workspace.current?.removeAttribute("data-tab-focus"); }
    function visibility() { if (document.hidden) session.pause(); }
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", pointer, true);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", pointer, true);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [change, preferences.wpm, session, toggle]);

  return <>
    <main ref={workspace} id="reading-workspace" className="workspace" data-layout={preferences.layout}>
      <Playback session={session} preferences={preferences} change={change} settings={() => setDialog("settings")} toggle={toggle} />
      <section className="book-panel panel" aria-label="Book content">
        <header className="book-heading">
          <div className="book-heading-text"><h2>{book.title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
        </header>
        <nav className="book-tools" aria-label="Book tools">
          <IconButton icon={List} label="Contents" onClick={() => setDialog("contents")} />
          {book.main && <IconButton icon={BookOpen} label="Start of text" onClick={() => navigate(book.main!)} />}
          <IconButton icon={NotebookPen} label="Highlights and notes" onClick={() => setDialog("annotations")} />
          <IconButton icon={Crosshair} label="Jump to current word" onClick={jump} disabled={!session.sentence} />
        </nav>
        <SourceView book={book} unit={shownUnit} mode={mode} active={active} following={followTarget}
          annotations={annotations.values} onManualSelection={session.pause}
          onHighlight={(range, highlighted) => annotations.update(range, { highlighted },
            highlighted ? "Highlight saved." : "Highlight removed.")}
          onNote={setNoteTarget} navigation={navigation} onVisibleUnit={setVisiblePdfUnit} onSelection={select} onLink={link => {
            if (book.format === "epub") {
              const destination = book.destination(link);
              if (destination) navigate(destination);
            }
          }} />
        <footer className="chapter-nav">
          <button className="button text-icon" disabled={shownUnit === 0} onClick={() =>
            navigate({ unit: shownUnit - 1, offset: 0, label: "" })}>
            <ArrowLeft size={16} aria-hidden="true" />Previous {book.format === "pdf" ? "page" : "section"}
          </button>
          <span>{shownUnit + 1} / {book.units.length}</span>
          <button className="button text-icon" disabled={shownUnit === book.units.length - 1} onClick={() =>
            navigate({ unit: shownUnit + 1, offset: 0, label: "" })}>
            Next {book.format === "pdf" ? "page" : "section"}<ArrowRight size={16} aria-hidden="true" />
          </button>
        </footer>
      </section>
    </main>
    <p className={annotations.feedback.startsWith("Could not") ? "annotation-error" : "sr-only"}
      role="status">{annotations.feedback}</p>
    {dialog === "annotations" && !noteTarget && <AnnotationsDialog book={book} entries={annotations.values}
      tab={annotationTab} selectTab={setAnnotationTab}
      close={() => setDialog(undefined)} jump={range => navigate({ ...range.start, label: "" })}
      edit={setNoteTarget} update={annotations.update} />}
    {noteTarget && <NoteEditor key={rangeKey(noteTarget)} quote={excerpt(book, noteTarget)}
      note={annotations.values.find(item => rangeKey(item.range) === rangeKey(noteTarget))?.note}
      close={() => setNoteTarget(undefined)} save={note => annotations.update(noteTarget, { note }, "Note saved.")} />}
    {dialog === "contents" && <Dialog title="Contents" onClose={() => setDialog(undefined)}>
      <ol className="contents-list">{book.contents.map((entry, index) => <li key={index}>
        <button className="button" style={{ paddingInlineStart: 12 + Math.min(5, entry.depth ?? 0) * 12 }}
          onClick={() => navigate(entry)} aria-current={shownUnit === entry.unit && view.label === entry.label ? "location" : undefined}>
          {entry.label}
        </button>
      </li>)}</ol>
    </Dialog>}
    {dialog === "settings" && <ReaderSettings preferences={preferences} change={change}
      follow={changeFollow} close={() => setDialog(undefined)} />}
  </>;
}
