import { BookOpen, Columns2, FolderOpen, LibraryBig, PanelTop, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import type { Account, LibraryBook, SavedProgress } from "./api";
import { errorMessage, SignIn } from "./Auth";
import { openBook } from "./books/open";
import type { Book } from "./books/open";
import { resolves } from "./positions";
import type { ReadingPosition } from "./positions";
import { localPreferences } from "./preferences";
import type { Preferences } from "./preferences";
import { ProgressSync } from "./progress";
import { Reader } from "./Reader";
import { ReaderSession } from "./session";
import { Dialog } from "./ui";

interface Opened { session: ReaderSession; file: Blob; item?: LibraryBook }
const sampleUrl = import.meta.env.BASE_URL + "books/the-measure-of-light.epub";
const localPositionKey = (hash: string) => `rsvp-position:${hash}`;

function localPosition(book: Book): ReadingPosition | null {
  try {
    return JSON.parse(localStorage.getItem(localPositionKey(book.sha256)) ?? "null");
  } catch {
    return null;
  }
}

export default function App() {
  const [account, setAccount] = useState<Account | null>(null);
  const [preferences, setPreferences] = useState(localPreferences);
  const [opened, setOpened] = useState<Opened>();
  const [dialog, setDialog] = useState<"library" | "auth">();
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [library, setLibrary] = useState<LibraryBook[]>([]);
  const [libraryStatus, setLibraryStatus] = useState("");
  const [online, setOnline] = useState(navigator.onLine);
  const [conflicts, setConflicts] = useState<Record<string, SavedProgress>>({});
  const syncs = useRef(new Map<string, ProgressSync>());
  const filePicker = useRef<HTMLInputElement>(null);
  const currentAccount = useRef<Account | null>(null);
  const authOperation = useRef(0);
  const openOperation = useRef(0);
  const preferencesWrite = useRef<Partial<Preferences>>({});
  const preferencesSending = useRef(false);
  const latestPreferences = useRef(preferences);
  const openedRef = useRef<Opened | undefined>(undefined);

  function setCurrent(next: Opened | undefined) {
    const previous = openedRef.current;
    if (previous?.session !== next?.session) previous?.session.pause();
    if (previous?.session.book !== next?.session.book) previous?.session.book.dispose();
    openedRef.current = next;
    setOpened(next);
  }

  function applyPreferences(value: Preferences) {
    latestPreferences.current = value;
    setPreferences(value);
  }

  async function flushPreferences() {
    const owner = currentAccount.current?.id;
    const pending = preferencesWrite.current;
    if (!owner || preferencesSending.current || !Object.keys(pending).length) return;
    preferencesSending.current = true;
    preferencesWrite.current = {};
    try {
      await api.updatePreferences(pending);
    } catch {
      if (currentAccount.current?.id === owner) preferencesWrite.current = { ...pending, ...preferencesWrite.current };
    } finally {
      preferencesSending.current = false;
    }
  }

  function change(value: Partial<Preferences>) {
    const next = { ...latestPreferences.current, ...value };
    applyPreferences(next);
    if (account) {
      preferencesWrite.current = { ...preferencesWrite.current, ...value };
      void flushPreferences();
    } else {
      try { localStorage.setItem("rsvp-preferences", JSON.stringify(next)); } catch { /* Storage can be disabled. */ }
    }
  }

  function setIdentity(next: Account | null) {
    currentAccount.current = next;
    setAccount(next);
    if (next) void api.preferences().then(value => {
      if (currentAccount.current?.id === next.id) applyPreferences({ ...value, ...preferencesWrite.current });
    }).catch(failure => {
      if (currentAccount.current?.id === next.id) setNotice(errorMessage(failure));
    });
  }

  useEffect(() => {
    const operation = authOperation.current;
    void api.session().then(({ account }) => {
      if (operation === authOperation.current) setIdentity(account);
    }).catch(() => undefined);
    void sample();
    return () => {
      openOperation.current++;
      openedRef.current?.session.pause();
      openedRef.current?.session.book.dispose();
      syncs.current.forEach(sync => sync.close());
    };
  }, []);

  useEffect(() => { opened?.session.configure(preferences); }, [opened, preferences]);

  useEffect(() => {
    if (!opened || opened.item || account) return;
    const { session } = opened;
    let last = session.current;
    function save() {
      const current = session.current;
      if (!current || (current.unit === last?.unit && current.offset === last.offset)) return;
      try { localStorage.setItem(localPositionKey(current.sha256), JSON.stringify(current)); } catch { /* Storage can be disabled. */ }
      last = current;
    }
    const stop = session.subscribe(() => { if (session.getFrame().state !== "playing") save(); });
    const interval = window.setInterval(save, 3000);
    window.addEventListener("pagehide", save);
    return () => {
      save();
      stop();
      window.clearInterval(interval);
      window.removeEventListener("pagehide", save);
    };
  }, [opened, account]);

  useEffect(() => {
    const tick = () => {
      syncs.current.forEach(sync => void sync.flush());
      void flushPreferences();
    };
    function connectivity() {
      setOnline(navigator.onLine);
      if (navigator.onLine) tick();
    }
    window.addEventListener("online", connectivity);
    window.addEventListener("offline", connectivity);
    const interval = window.setInterval(tick, 3000);
    return () => {
      window.removeEventListener("online", connectivity);
      window.removeEventListener("offline", connectivity);
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (!opened?.item) return;
    const { session, item } = opened;
    const sync = syncs.current.get(item.id);
    if (!sync) return;
    let state = session.getFrame().state;
    let last = session.current;
    const stop = session.subscribe(() => {
      const current = session.current;
      const next = session.getFrame().state;
      const moved = current && (current.unit !== last?.unit || current.offset !== last?.offset);
      if (moved) sync.track(current);
      if (state !== next || (next === "paused" && moved)) void sync.flush();
      state = next;
      last = current;
    });
    function onVisibility() {
      if (document.hidden) session.pause();
      void sync?.flush();
    }
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onVisibility);
      void sync.flush();
    };
  }, [opened]);

  function syncFor(item: LibraryBook, saved: SavedProgress) {
    const previous = syncs.current.get(item.id);
    if (previous) {
      previous.refresh(saved);
      return previous;
    }
    const sync = new ProgressSync(item.id, saved, conflict => {
      setConflicts(current => {
        const next = { ...current };
        if (conflict) next[item.id] = conflict;
        else delete next[item.id];
        return next;
      });
    });
    syncs.current.set(item.id, sync);
    return sync;
  }

  function reader(book: Book, saved?: SavedProgress["position"], fallback?: Book["main"]) {
    return new ReaderSession(book, latestPreferences.current,
      saved && resolves(saved, book.sha256, book.units) ? saved : fallback);
  }

  async function sample() {
    const operation = ++openOperation.current;
    setBusy("Opening sample book…");
    try {
      const response = await fetch(sampleUrl);
      if (!response.ok) throw new Error("The sample book is unavailable.");
      const file = await response.blob();
      const book = await openBook(file, "the-measure-of-light.epub");
      if (operation !== openOperation.current) { book.dispose(); return; }
      setCurrent({ session: reader(book, currentAccount.current ? null : localPosition(book), book.main), file });
    } catch (failure) {
      if (operation === openOperation.current) setNotice(errorMessage(failure));
    } finally {
      if (operation === openOperation.current) setBusy("");
    }
  }

  async function store(value: Opened, operation: number, restore = false) {
    const owner = currentAccount.current?.id;
    if (!owner) return;
    const initialFrame = value.session.getFrame();
    setBusy("Saving to your library…");
    try {
      const item = await api.upload(value.file, value.session.book);
      const saved = await api.progress(item.id);
      if (operation !== openOperation.current || currentAccount.current?.id !== owner) return;
      const sync = syncFor(item, saved);
      const savedPosition = sync.latest;
      if (!savedPosition && value.session.current) sync.track(value.session.current);
      const session = restore && savedPosition && value.session.getFrame() === initialFrame
        ? reader(value.session.book, savedPosition) : value.session;
      setCurrent({ ...value, item, session });
      setLibrary(current => [item, ...current.filter(book => book.id !== item.id)]);
      setNotice("Book saved to your library.");
    } catch (failure) {
      if (operation === openOperation.current) setNotice(errorMessage(failure));
    } finally {
      if (operation === openOperation.current) setBusy("");
    }
  }

  async function importFile(file: File) {
    const operation = ++openOperation.current;
    setBusy("Checking book…");
    setNotice("");
    setDialog(undefined);
    try {
      const book = await openBook(file, file.name);
      if (operation !== openOperation.current) { book.dispose(); return; }
      const value = { session: reader(book, currentAccount.current ? null : localPosition(book)), file };
      setCurrent(value);
      if (currentAccount.current) await store(value, operation, true);
    } catch (failure) {
      if (operation === openOperation.current) setNotice(errorMessage(failure));
    } finally {
      if (operation === openOperation.current) setBusy("");
    }
  }

  async function reopen(item: LibraryBook) {
    const owner = currentAccount.current?.id;
    const operation = ++openOperation.current;
    setDialog(undefined);
    setBusy("Opening your book…");
    setNotice("");
    try {
      const [file, saved] = await Promise.all([api.download(item.id), api.progress(item.id)]);
      const book = await openBook(file, `book.${item.format}`);
      if (operation !== openOperation.current || currentAccount.current?.id !== owner) { book.dispose(); return; }
      if (book.sha256 !== item.sha256) {
        book.dispose();
        throw new Error("The downloaded file does not match the saved book.");
      }
      const initial = syncFor(item, saved).latest;
      if (initial && !resolves(initial, book.sha256, book.units)) {
        setNotice("The saved position is unavailable for this version of the book.");
      }
      setCurrent({ file, item, session: reader(book, initial) });
    } catch (failure) {
      if (operation === openOperation.current) setNotice(errorMessage(failure));
    } finally {
      if (operation === openOperation.current) setBusy("");
    }
  }

  async function showLibrary() {
    setDialog("library");
    setLibraryStatus("");
    const owner = currentAccount.current?.id;
    if (!owner) return;
    setLibraryStatus("Loading your library…");
    try {
      const books = await api.library();
      if (currentAccount.current?.id === owner) { setLibrary(books); setLibraryStatus(""); }
    } catch (failure) {
      if (currentAccount.current?.id === owner) setLibraryStatus(errorMessage(failure));
    }
  }

  async function signOut() {
    try {
      openedRef.current?.session.pause();
      await Promise.all([...syncs.current.values()].map(sync => sync.flush()));
      await api.signOut();
      authOperation.current++;
      openOperation.current++;
      syncs.current.forEach(sync => sync.close());
      syncs.current.clear();
      preferencesWrite.current = {};
      setIdentity(null);
      applyPreferences(localPreferences());
      setConflicts({});
      setLibrary([]);
      setNotice("");
      setDialog(undefined);
      if (openedRef.current?.item) { setCurrent(undefined); void sample(); }
      else setBusy("");
    } catch (failure) {
      setLibraryStatus(errorMessage(failure));
    }
  }

  const conflict = opened?.item ? conflicts[opened.item.id] : undefined;
  function resolveConflict(useDevice: boolean) {
    if (!opened?.item || !conflict) return;
    syncs.current.get(opened.item.id)?.resolve(useDevice);
    if (!useDevice) setCurrent({ ...opened, session: reader(opened.session.book, conflict.position) });
  }

  return <div className="shell">
    <header className="workspace-header">
      <a className="brand" href="#reading-workspace"><BookOpen size={23} aria-hidden="true" />RSVP Reader</a>
      <div className="layout-switch" role="group" aria-label="Reader layout">
        <button className="button" aria-pressed={preferences.layout === "stacked"} onClick={() => change({ layout: "stacked" })}>
          <PanelTop size={16} aria-hidden="true" />Stacked</button>
        <button className="button" aria-pressed={preferences.layout === "side"} onClick={() => change({ layout: "side" })}>
          <Columns2 size={16} aria-hidden="true" />Side by side</button>
      </div>
      <div className="header-actions">
        <button className="button text-icon" onClick={() => filePicker.current?.click()}><FolderOpen size={18} aria-hidden="true" />Open book</button>
        <button className="button text-icon" onClick={() => void showLibrary()}><LibraryBig size={18} aria-hidden="true" />Library</button>
      </div>
      <input className="sr-only" tabIndex={-1} ref={filePicker} type="file" aria-label="Choose an EPUB or PDF"
        accept=".epub,.pdf,application/epub+zip,application/pdf" onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void importFile(file);
        }} />
    </header>
    {!online && <p className="message" role="status">Offline. You can keep reading this book.</p>}
    {busy && <p className="message" role="status">{busy}</p>}
    {notice && <div className="message" role="status">{notice}
      <button className="button" onClick={() => setNotice("")}>Dismiss</button></div>}
    {conflict && <div className="message" role="alert">Another device saved a newer reading position.
      <button className="button" onClick={() => resolveConflict(false)}>Go to saved position</button>
      <button className="button" onClick={() => resolveConflict(true)}>Save this position</button>
    </div>}
    {opened ? <Reader key={opened.session.instance} session={opened.session} preferences={preferences} change={change}
      annotationScope={String(account?.id ?? "guest")} /> :
      <main id="reading-workspace" className="empty-workspace"><p>{busy || "Open an EPUB or PDF to start reading."}</p></main>}
    {dialog === "library" && <Dialog title="Library" onClose={() => setDialog(undefined)}>
      {account ? <>
        <p className="muted">{account.email}</p>
        <div className="library-actions">
          <button className="button" onClick={() => filePicker.current?.click()}>Open a file</button>
          {opened && !opened.item && <button className="button" disabled={Boolean(busy)}
            onClick={() => { setDialog(undefined); void store(opened, openOperation.current); }}>Save open book</button>}
          <button className="button" onClick={() => void signOut()}>Sign out</button>
        </div>
        {libraryStatus && <p role="status">{libraryStatus}</p>}
        {!libraryStatus && !library.length && <p className="muted">Open a book to add it to your library.</p>}
        <ul className="library-list">{library.map(item => <li key={item.id}>
          <button className="button" onClick={() => void reopen(item)}>
            <span>{item.title}</span><small>{item.format === "pdf" ? "PDF" : "EPUB"}</small>
          </button>
        </li>)}</ul>
      </> : <>
        <p>Sign in to save books and pick up where you left off on another device.</p>
        <button className="button text-icon" onClick={() => setDialog("auth")}>
          <UserRound size={17} aria-hidden="true" />Sign in or create an account</button>
      </>}
    </Dialog>}
    {dialog === "auth" && <SignIn onClose={() => setDialog(undefined)} signedIn={next => {
      authOperation.current++;
      setIdentity(next);
      void showLibrary();
    }} />}
  </div>;
}
