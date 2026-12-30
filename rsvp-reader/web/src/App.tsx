import { BookOpen, Columns2, FolderOpen, LibraryBig, PanelTop, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { MouseEvent } from "react";
import { Account as AccountPage, ProfilePhoto } from "./Account";
import { clearAnnotations } from "./annotations";
import { listenAndroid, localOnly, packaged, revokeSessions, scopeFor } from "./native";
import { api, bindAccount } from "./api";
import type { Account, LibraryBook, SavedProgress } from "./api";
import { errorMessage, SignIn } from "./Auth";
import { clearActivity, clearSyncedActivity, deviceBooks, readActivity, recordActivity, writeDeviceBook } from "./books/library";
import type { DeviceBook, ShelfBook } from "./books/library";
import { openBook } from "./books/open";
import type { Book } from "./books/open";
import { Library } from "./Library";
import { resolves } from "./positions";
import { localPreferences } from "./preferences";
import type { Preferences } from "./preferences";
import { ProgressSync } from "./progress";
import { Reader } from "./Reader";
import { ReaderSession } from "./session";

interface Opened { session: ReaderSession; scope: string; sample?: boolean; remoteId?: string }
const sampleUrl = import.meta.env.BASE_URL + "books/the-measure-of-light.epub";
const browserPath = () => window.location.pathname + window.location.search;
const bookPath = (sha256: string) => `/read/${sha256}`;
const unsynced = { position: null, revision: 0, finished: false };

// A same-hash server listing does not link an offline import until progress is queued.
function readingId(item: ShelfBook) {
  return packaged && item.local ? item.local.remoteId : item.remoteId;
}

function shelfBooks(local: DeviceBook[], remote: LibraryBook[], scope: string) {
  const entries = new Map<string, ShelfBook>();
  for (const book of local) entries.set(book.sha256, {
    ...book, local: book, remoteId: book.remoteId, readingStatus: "new", lastReadAt: null,
  });
  for (const book of remote) entries.set(book.sha256, { ...book, local: entries.get(book.sha256)?.local, remoteId: book.id });
  for (const book of entries.values()) {
    const activity = readActivity(scope, book.sha256);
    if (!activity) continue;
    if (activity.finished) book.readingStatus = "finished";
    else if (activity.position && book.readingStatus === "new") book.readingStatus = "reading";
    if (activity.at && Date.parse(activity.at) > (Date.parse(book.lastReadAt ?? "") || 0)) book.lastReadAt = activity.at;
  }
  return [...entries.values()].sort((a, b) => (Date.parse(b.lastReadAt ?? "") || 0) -
    (Date.parse(a.lastReadAt ?? "") || 0) || a.title.localeCompare(b.title));
}

export default function App() {
  const [path, setPath] = useState(browserPath);
  const [account, setAccount] = useState<Account | null>(null);
  const [usernameSignup, setUsernameSignup] = useState(false);
  const [accountReady, setAccountReady] = useState(false);
  const [readyScope, setReadyScope] = useState<string>();
  const [preferences, setPreferences] = useState(localPreferences);
  const [opened, setOpened] = useState<Opened>();
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [local, setLocal] = useState<DeviceBook[]>([]);
  const [remote, setRemote] = useState<LibraryBook[]>([]);
  const [libraryStatus, setLibraryStatus] = useState("");
  const [online, setOnline] = useState(navigator.onLine);
  const [syncing, setSyncing] = useState<ReadonlySet<string>>(new Set());
  const [conflicts, setConflicts] = useState<Record<string, SavedProgress>>({});
  const currentPath = useRef(path);
  const currentAccount = useRef<Account | null>(null);
  const openedRef = useRef<Opened | undefined>(undefined);
  const localRef = useRef<DeviceBook[]>([]);
  const uploads = useRef(new Set<string>());
  const edits = useRef(new Set<string>());
  const syncs = useRef(new Map<string, ProgressSync>());
  const filePicker = useRef<HTMLInputElement>(null);
  const openOperation = useRef(0);
  const preferencesWrite = useRef<Partial<Preferences>>({});
  const preferencesSending = useRef(false);
  const shelfRevision = useRef(0);
  const latestPreferences = useRef(preferences);

  const scope = scopeFor(account);
  const pathname = path.split("?")[0];
  const hash = /^\/read\/([a-f0-9]{64})\/?$/.exec(pathname)?.[1];
  const page = pathname === "/account" ? "account" : hash || pathname === "/read" ? "reader" : "library";
  const showAnnotations = new URLSearchParams(path.split("?")[1]).get("view") === "annotations";
  const books = shelfBooks(local, remote, scope);
  const readerOpen = opened?.scope === scope && (hash ? !opened.sample && opened.session.book.sha256 === hash : opened.sample) ? opened : undefined;

  function setCurrent(next: Opened | undefined) {
    const previous = openedRef.current;
    if (previous?.session !== next?.session) previous?.session.pause();
    if (previous?.session.book !== next?.session.book) previous?.session.book.dispose();
    openedRef.current = next;
    setOpened(next);
  }

  function applyPath(next: string) {
    if (next === currentPath.current) return;
    if (next.split("?")[0] !== currentPath.current.split("?")[0]) {
      openedRef.current?.session.pause();
      openOperation.current++;
      setBusy("");
      setNotice("");
    }
    currentPath.current = next;
    setPath(next);
  }

  function navigate(next: string) {
    if (next === currentPath.current) return;
    history.pushState(null, "", next);
    applyPath(next);
  }

  function follow(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    navigate(event.currentTarget.pathname + event.currentTarget.search);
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
    if (currentAccount.current) {
      preferencesWrite.current = { ...preferencesWrite.current, ...value };
      void flushPreferences();
    } else {
      try { localStorage.setItem("rsvp-preferences", JSON.stringify(next)); } catch { /* Storage can be disabled. */ }
    }
  }

  function setIdentity(next: Account | null) {
    const previous = currentAccount.current;
    currentAccount.current = next;
    bindAccount(next);
    setAccount(next);
    if (previous?.id === next?.id) return;
    openOperation.current++;
    setCurrent(undefined);
    syncs.current.forEach(sync => sync.close());
    syncs.current.clear();
    setConflicts({});
    setReadyScope(undefined);
    localRef.current = [];
    setLocal([]);
    setRemote([]);
    setLibraryStatus("");
    setBusy("");
    setNotice("");
    preferencesWrite.current = {};
    applyPreferences(localPreferences());
    if (next) void api.preferences().then(value => {
      if (currentAccount.current?.id === next.id) applyPreferences({ ...value, ...preferencesWrite.current });
    }).catch(() => undefined);
  }

  useEffect(() => {
    let mounted = true;
    const changed = (event: StorageEvent) => {
      if (event.key === "rsvp-session-change") {
        openedRef.current?.session.pause();
        window.location.reload();
      }
    };
    window.addEventListener("storage", changed);
    const stopAndroid = listenAndroid(() => openedRef.current?.session.pause());
    void api.bootstrap().then(result => {
      if (mounted) {
        setUsernameSignup(result.usernameSignup);
        setIdentity(result.account);
      }
    })
      .catch(() => undefined).finally(() => { if (mounted) setAccountReady(true); });
    if (window.location.pathname === "/") {
      history.replaceState(null, "", "/library");
      applyPath("/library");
    }
    const pop = () => applyPath(browserPath());
    window.addEventListener("popstate", pop);
    return () => {
      stopAndroid?.();
      mounted = false;
      window.removeEventListener("storage", changed);
      openOperation.current++;
      window.removeEventListener("popstate", pop);
      openedRef.current?.session.pause();
      openedRef.current?.session.book.dispose();
      syncs.current.forEach(sync => sync.close());
    };
  }, []);

  function replaceLocal(book: DeviceBook, remove = false) {
    if (scopeFor(currentAccount.current) !== book.scope) return;
    const next = localRef.current.filter(entry => entry.sha256 !== book.sha256);
    if (!remove) next.push(book);
    localRef.current = next;
    setLocal(next);
  }

  function updateRemote(book: LibraryBook) {
    shelfRevision.current++;
    setRemote(current => [book, ...current.filter(entry => entry.id !== book.id)]);
  }

  useEffect(() => {
    if (!accountReady) return;
    let active = true;
    const owner = account?.id;
    void Promise.allSettled([deviceBooks(scope), owner ? api.library() : Promise.resolve([] as LibraryBook[])]).then(([device, cloud]) => {
      if (!active) return;
      // Hide cached books deleted from the signed-in library on another device.
      const available = cloud.status === "fulfilled" ? new Set(cloud.value.map(book => book.id)) : undefined;
      const list = device.status === "fulfilled" ? device.value.filter(book => {
        if (!book.remoteId || !available || available.has(book.remoteId)) return true;
        void writeDeviceBook(book, true).catch(() => undefined);
        return false;
      }) : [];
      localRef.current = list;
      setLocal(list);
      if (cloud.status === "fulfilled") setRemote(cloud.value);
      else setLibraryStatus("The synced library is unavailable. Books saved on this device are still listed.");
      if (device.status === "rejected" && !owner) setLibraryStatus("The device library is unavailable.");
      if (owner) {
        const ids = new Set(list.map(book => book.remoteId));
        if (cloud.status === "fulfilled") cloud.value.forEach(book => ids.add(book.id));
        for (const id of ids) {
          if (!id) continue;
          const sync = syncFor(id, unsynced);
          if (sync.hasPending) void sync.flush();
          else syncs.current.delete(id);
        }
      }
      setReadyScope(scope);
      void flushUploads();
    });
    return () => { active = false; };
  }, [accountReady, scope]);

  useEffect(() => {
    if (page !== "library" || !account || readyScope !== scope || !online) return;
    let active = true;
    const revision = shelfRevision.current;
    void api.library().then(items => {
      if (!active || revision !== shelfRevision.current) return;
      setRemote(items);
      setLibraryStatus("");
      const available = new Set(items.map(book => book.id));
      for (const local of localRef.current) {
        if (!local.remoteId || available.has(local.remoteId)) continue;
        replaceLocal(local, true);
        void writeDeviceBook(local, true).catch(() => undefined);
      }
    }).catch(() => {
      if (active) setLibraryStatus("The synced library is unavailable. Books saved on this device are still listed.");
    });
    return () => { active = false; };
  }, [page, scope, readyScope, online]);

  useEffect(() => { opened?.session.configure(preferences); }, [opened, preferences]);

  useEffect(() => {
    if (!opened) return;
    const { session, remoteId } = opened;
    const owner = opened.sample ? `sample:${opened.scope}` : opened.scope;
    let last = session.current;
    let finished = Boolean(last && readActivity(owner, last.sha256)?.finished);
    const sync = remoteId ? syncs.current.get(remoteId) : undefined;
    function save() {
      const position = session.current;
      const complete = finished || session.getFrame().state === "finished";
      if (!position || (position.unit === last?.unit && position.offset === last.offset && complete === finished)) return;
      last = position;
      finished = complete;
      recordActivity(owner, position.sha256, { position, finished, at: new Date().toISOString() });
      sync?.track(position, finished);
      void sync?.flush();
    }
    const stop = session.subscribe(() => { if (!session.getPlaying()) save(); });
    const tick = window.setInterval(save, 3000);
    const hide = () => { if (document.hidden) session.pause(); save(); };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", hide);
    return () => {
      save();
      stop();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", hide);
      window.clearInterval(tick);
    };
  }, [opened]);

  useEffect(() => {
    const tick = () => {
      syncs.current.forEach(sync => void sync.flush());
      void flushPreferences();
    };
    async function checkAccount(reconnected: boolean) {
      const previous = currentAccount.current;
      const result = await api.recheck(reconnected);
      if (currentAccount.current !== previous) return;
      if (result && result.account?.id !== previous?.id) {
        setUsernameSignup(result.usernameSignup);
        sessionChanged(null);
        return;
      }
      tick();
      void flushUploads();
    }
    function connectivity() {
      setOnline(navigator.onLine);
      if (!navigator.onLine) return;
      void revokeSessions().catch(() => undefined);
      void checkAccount(true).catch(() => undefined);
    }
    window.addEventListener("online", connectivity);
    window.addEventListener("offline", connectivity);
    const interval = window.setInterval(tick, 3000);
    const uploadsInterval = window.setInterval(() => {
      void revokeSessions().catch(() => undefined);
      void checkAccount(false).catch(() => undefined);
    }, 30000);
    return () => {
      window.removeEventListener("online", connectivity);
      window.removeEventListener("offline", connectivity);
      window.clearInterval(interval);
      window.clearInterval(uploadsInterval);
    };
  }, []);

  function syncFor(id: string, saved: SavedProgress) {
    const previous = syncs.current.get(id);
    if (previous) { previous.refresh(saved); return previous; }
    const sync = new ProgressSync(scopeFor(currentAccount.current), id, saved, conflict => {
      setConflicts(current => {
        const next = { ...current };
        if (conflict) next[id] = conflict;
        else delete next[id];
        return next;
      });
    });
    syncs.current.set(id, sync);
    return sync;
  }

  function reader(book: Book, saved?: SavedProgress["position"], fallback?: Book["main"]) {
    return new ReaderSession(book, latestPreferences.current,
      saved && resolves(saved, book.sha256, book.units) ? saved : fallback);
  }

  function rememberOpen(value: Opened, finished = false) {
    const { sha256 } = value.session.book;
    const last = readActivity(value.scope, sha256);
    recordActivity(value.scope, sha256, { position: value.session.current ?? last?.position,
      finished: finished || Boolean(last?.finished),
      at: new Date().toISOString() });
  }

  async function sample() {
    const operation = ++openOperation.current;
    setBusy("Opening sample book…");
    try {
      if (import.meta.env.MODE === "android-debug") {
        const { harbor } = await import("./books/harbor");
        const { book, initial } = await harbor();
        if (operation !== openOperation.current) { book.dispose(); return; }
        setCurrent({ session: new ReaderSession(book, latestPreferences.current, initial), scope, sample: true });
        return;
      }
      const response = await fetch(sampleUrl);
      if (!response.ok) throw new Error("The sample book is unavailable.");
      const book = await openBook(await response.blob(), "the-measure-of-light.epub");
      if (operation !== openOperation.current) { book.dispose(); return; }
      setCurrent({ session: reader(book, readActivity(`sample:${scope}`, book.sha256)?.position, book.main), scope, sample: true });
    } catch (failure) {
      if (operation === openOperation.current) setNotice(errorMessage(failure));
    } finally {
      if (operation === openOperation.current) setBusy("");
    }
  }

  async function flushUploads(attempted = new Set<string>()) {
    const owner = currentAccount.current?.id;
    if (!owner || !navigator.onLine || uploads.current.size) return;
    const book = localRef.current.find(entry => entry.scope === scopeFor(currentAccount.current) && !entry.remoteId &&
      !edits.current.has(entry.sha256) && !attempted.has(entry.sha256));
    if (!book) return;
    uploads.current.add(book.sha256);
    setSyncing(new Set(uploads.current));
    attempted.add(book.sha256);
    try {
      const item = await api.upload(book.file, book);
      if (currentAccount.current?.id !== owner) return;
      const saved = await api.progress(item.id).catch(() => unsynced);
      if (currentAccount.current?.id !== owner) return;
      const sync = syncFor(item.id, saved);
      const activity = readActivity(book.scope, book.sha256);
      const current = openedRef.current;
      const active = current?.session.book.sha256 === book.sha256 && current.scope === book.scope && !current.sample ? current : undefined;
      const position = active?.session.current ?? activity?.position;
      if (position && (!saved.position || packaged)) {
        sync.trackImport(position, activity?.finished || active?.session.getFrame().state === "finished");
        void sync.flush();
      }
      // Sign-out treats linked files as disposable only after progress is queued.
      const linked = { ...book, remoteId: item.id, title: item.title };
      updateRemote(item);
      replaceLocal(linked);
      if (attempted.size === 1) setLibraryStatus("");
      void writeDeviceBook(linked).catch(() => undefined);
      if (active) {
        active.session.book.title = item.title;
        setCurrent({ ...active, remoteId: item.id });
        setNotice("Book saved to your library.");
      }
    } catch {
      if (currentAccount.current?.id === owner) setLibraryStatus("Could not sync your library. Sync will retry automatically.");
    } finally {
      uploads.current.delete(book.sha256);
      setSyncing(new Set(uploads.current));
      if (currentAccount.current?.id === owner) void flushUploads(attempted);
    }
  }

  async function importFile(file: File) {
    const operation = ++openOperation.current;
    const owner = scopeFor(currentAccount.current);
    setBusy("Checking book…");
    setNotice("");
    let document: Awaited<ReturnType<typeof openBook>> | undefined;
    try {
      document = await openBook(file, file.name);
      if (operation !== openOperation.current) return;
      const sha256 = document.sha256;
      const existing = books.find(entry => entry.sha256 === sha256);
      const item: DeviceBook = {
        scope: owner, sha256: document.sha256, format: document.format,
        title: existing?.title ?? document.title, author: existing?.author ?? document.author,
        remoteId: existing && readingId(existing), file,
      };
      let deviceError = false;
      try { await writeDeviceBook(item); }
      catch { deviceError = true; }
      replaceLocal(item);
      if (operation !== openOperation.current) { void flushUploads(); return; }
      const saved = item.remoteId && navigator.onLine ? await api.progress(item.remoteId).catch(() => undefined) : undefined;
      if (operation !== openOperation.current) { void flushUploads(); return; }
      const sync = item.remoteId ? syncFor(item.remoteId, saved ?? unsynced) : undefined;
      const position = sync?.latest;
      document.title = item.title;
      const value = { scope: owner, remoteId: item.remoteId,
        session: reader(document, position ?? readActivity(owner, item.sha256)?.position) };
      setCurrent(value);
      document = undefined;
      rememberOpen(value, saved?.finished);
      navigate(bookPath(item.sha256));
      setBusy("");
      if (deviceError) setNotice("Could not save a copy on this device. You can keep reading this book.");
      if (saved && !position && value.session.current) {
        sync?.track(value.session.current);
        void sync?.flush();
      }
      void flushUploads();
    } catch (failure) {
      if (operation === openOperation.current) setNotice(errorMessage(failure));
    } finally {
      document?.dispose();
      if (operation === openOperation.current) setBusy("");
    }
  }

  async function reopen(item: ShelfBook) {
    const linked = readingId(item);
    const operation = ++openOperation.current;
    setBusy("Opening your book…");
    setNotice("");
    let document: Awaited<ReturnType<typeof openBook>> | undefined;
    try {
      const [file, saved] = await Promise.all([
        item.local ? Promise.resolve(item.local.file) : api.download(item.remoteId!),
        linked && navigator.onLine ? api.progress(linked).catch(() => undefined) : undefined,
      ]);
      document = await openBook(file, `book.${item.format}`);
      if (operation !== openOperation.current) return;
      if (document.sha256 !== item.sha256) throw new Error("The saved file does not match this book.");
      const remoteId = linked ?? localRef.current.find(book => book.sha256 === item.sha256)?.remoteId;
      const sync = remoteId ? syncFor(remoteId, saved ?? unsynced) : undefined;
      const initial = sync?.latest ?? readActivity(scope, item.sha256)?.position;
      if (initial && !resolves(initial, document.sha256, document.units)) {
        setNotice("The saved position is unavailable for this version of the book.");
      }
      document.title = item.title;
      const value = { scope, remoteId, session: reader(document, initial) };
      setCurrent(value);
      document = undefined;
      rememberOpen(value, saved?.finished);
      if (saved && sync && !sync.latest && value.session.current) {
        sync.track(value.session.current);
        void sync.flush();
      }
      if (item.remoteId && !item.local) {
        const cached = { scope, sha256: item.sha256, title: item.title, author: item.author,
          format: item.format, file, remoteId: item.remoteId };
        void writeDeviceBook(cached).then(() => replaceLocal(cached)).catch(() => undefined);
      }
    } catch (failure) {
      if (operation === openOperation.current) setNotice(errorMessage(failure));
    } finally {
      document?.dispose();
      if (operation === openOperation.current) setBusy("");
    }
  }

  useEffect(() => {
    if (page !== "reader" || readyScope !== scope) return;
    const previous = openedRef.current;
    if (previous?.scope === scope && (hash ? previous.session.book.sha256 === hash && !previous.sample : previous.sample)) {
      if (!previous.sample) rememberOpen(previous);
      return;
    }
    if (!hash) { void sample(); return; }
    const item = books.find(book => book.sha256 === hash);
    if (item) void reopen(item);
    else setNotice("This book is unavailable in your library.");
  }, [page, hash, readyScope, scope]);

  useEffect(() => {
    document.title = page === "reader" ? `${readerOpen?.session.book.title ?? "Reader"} | RSVP Reader` :
      `${page === "account" ? "Account" : "Library"} | RSVP Reader`;
  }, [page, readerOpen]);

  function sessionChanged(next: Account | null) {
    setIdentity(next);
    if (!import.meta.env.VITE_APP_API_ORIGIN) {
      try { localStorage.setItem("rsvp-session-change", crypto.randomUUID()); }
      catch { /* The API also checks the tab owner on each request. */ }
    }
  }

  async function signOut() {
    openedRef.current?.session.pause();
    if (!packaged) await Promise.all([...syncs.current.values()].map(sync => sync.flush()));
    const outgoing = scopeFor(currentAccount.current);
    await api.signOut();
    sessionChanged(null);
    if (packaged) {
      const books = await deviceBooks(outgoing);
      clearSyncedActivity(outgoing, books);
      const downloads = books.filter(book => book.remoteId);
      await Promise.all(downloads.map(book => writeDeviceBook(book, true)));
    }
  }

  async function editBook(item: ShelfBook, title?: string) {
    if (uploads.current.has(item.sha256)) throw new Error("This book is syncing. Try again in a moment.");
    const owner = scopeFor(currentAccount.current);
    edits.current.add(item.sha256);
    try {
      if (title !== undefined) {
        if (!title.trim()) throw new Error("Enter a title for this book.");
        if (item.remoteId) {
          const renamed = await api.renameBook(item.remoteId, title);
          if (scopeFor(currentAccount.current) === owner) updateRemote(renamed);
        }
        if (item.local) {
          const next = { ...item.local, title };
          await writeDeviceBook(next);
          replaceLocal(next);
        }
        if (openedRef.current?.scope === owner && openedRef.current.session.book.sha256 === item.sha256) {
          openedRef.current.session.book.title = title;
          setCurrent({ ...openedRef.current });
        }
        return;
      }
      if (item.remoteId) {
        await api.deleteBook(item.remoteId);
        shelfRevision.current++;
        syncs.current.get(item.remoteId)?.discard();
        syncs.current.delete(item.remoteId);
        if (scopeFor(currentAccount.current) === owner) setRemote(books => books.filter(book => book.id !== item.remoteId));
      }
      if (item.local) {
        await writeDeviceBook(item.local, true);
        replaceLocal(item.local, true);
      }
      if (openedRef.current?.scope === owner && openedRef.current.session.book.sha256 === item.sha256) setCurrent(undefined);
      clearActivity(owner, item.sha256);
      clearAnnotations(owner, item.sha256);
    } finally {
      edits.current.delete(item.sha256);
    }
  }

  const conflict = readerOpen?.remoteId ? conflicts[readerOpen.remoteId] : undefined;
  function resolveConflict(useDevice: boolean) {
    if (!readerOpen?.remoteId || !conflict) return;
    readerOpen.session.pause();
    syncs.current.get(readerOpen.remoteId)?.resolve(useDevice);
    if (!useDevice) {
      const next = { ...readerOpen, session: reader(readerOpen.session.book, conflict.position) };
      setCurrent(next);
      rememberOpen(next, conflict.finished);
    }
  }

  const openFile = () => filePicker.current?.click();
  const last = books.find(book => book.lastReadAt);
  const readerHref = opened ? opened.sample ? "/read" : bookPath(opened.session.book.sha256) :
    last ? bookPath(last.sha256) : "/read";

  return <div className="shell" data-page={page}>
    <header className="workspace-header site-header">
      <a className="brand" href="/library" onClick={follow}><BookOpen size={23} aria-hidden="true" />RSVP Reader</a>
      {page === "reader" && <div className="layout-switch" role="group" aria-label="Reader layout">
        <button className="button" aria-pressed={preferences.layout === "stacked"} onClick={() => change({ layout: "stacked" })}>
          <PanelTop size={16} aria-hidden="true" />Stacked</button>
        <button className="button" aria-pressed={preferences.layout === "side"} onClick={() => change({ layout: "side" })}>
          <Columns2 size={16} aria-hidden="true" />Side by side</button>
      </div>}
      <nav className="site-nav" aria-label="Main navigation">
        <a href="/library" aria-current={page === "library" ? "page" : undefined} onClick={follow}>
          <LibraryBig size={17} aria-hidden="true" />Library</a>
        <a href={readerHref} aria-current={page === "reader" ? "page" : undefined} onClick={follow}>
          <BookOpen size={17} aria-hidden="true" />Reader</a>
        <a href="/account" aria-current={page === "account" ? "page" : undefined} onClick={follow}>
          {account?.photo ? <ProfilePhoto key={account.id} path={account.photo} alt="" /> : <UserRound size={17} aria-hidden="true" />}Account</a>
      </nav>
    </header>
    <input className="sr-only" tabIndex={-1} ref={filePicker} type="file" aria-label="Choose an EPUB or PDF"
      accept=".epub,.pdf,application/epub+zip,application/pdf" onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void importFile(file);
      }} />
    {!online && <p className="message" role="status">Offline. You can keep reading books saved on this device.</p>}
    {busy && <p className="message" role="status">{busy}</p>}
    {notice && <div className="message" role="status">{notice}
      <button className="button" onClick={() => setNotice("")}>Dismiss</button></div>}
    {conflict && <div className="message" role="alert">Another device saved a newer reading position.
      <button className="button" onClick={() => resolveConflict(false)}>Go to saved position</button>
      <button className="button" onClick={() => resolveConflict(true)}>Save this position</button>
    </div>}
    {page === "library" && <Library key={scope} books={books} signedIn={Boolean(account)} loading={readyScope !== scope}
      status={libraryStatus} importing={Boolean(busy) || readyScope !== scope} syncing={syncing} openFile={openFile}
      follow={follow} rename={(item, title) => editBook(item, title)} remove={item => editBook(item)} />}
    {page === "account" && (localOnly ? <main className="empty-workspace">This build saves books on this device. Account sync requires a configured server.</main> : account ? <AccountPage key={account.id} account={account} change={next => {
        if (currentAccount.current === account) setIdentity(next);
      }} signOut={signOut} /> :
      accountReady ? <SignIn signedIn={sessionChanged} usernameSignup={usernameSignup} /> : <main className="empty-workspace" role="status">Checking your account…</main>)}
    {page === "reader" && (readerOpen ? <Reader key={readerOpen.session.instance} session={readerOpen.session}
      preferences={preferences} change={change} annotationScope={scope} showAnnotations={showAnnotations} /> :
      <main id="reading-workspace" className="empty-workspace">
        {!busy && readyScope === scope && <button className="button primary-button" onClick={openFile}>
          <FolderOpen size={17} aria-hidden="true" />Open new book</button>}
      </main>)}
  </div>;
}
