import { BookOpen, FolderOpen, LibraryBig, NotebookPen, Settings2, Trash2 } from "lucide-react";
import { useState } from "react";
import type { FormEvent, MouseEventHandler } from "react";
import { errorMessage } from "./Auth";
import type { ShelfBook } from "./books/library";
import { Dialog, IconButton } from "./ui";

const statusNames = { new: "Not started", reading: "Reading", finished: "Finished" };
export function Library({ books, signedIn, loading, status, importing, syncing, openFile, follow, rename, remove }: {
  books: ShelfBook[]; signedIn: boolean; loading: boolean; status: string; importing: boolean;
  syncing: ReadonlySet<string>;
  openFile: () => void;
  follow: MouseEventHandler<HTMLAnchorElement>;
  rename: (book: ShelfBook, title: string) => Promise<void>;
  remove: (book: ShelfBook) => Promise<void>;
}) {
  const [settings, setSettings] = useState<ShelfBook>();
  const latest = books.find(book => book.lastReadAt);
  return <main className="site-page library-page">
    <section className="library-intro">
      <div>
        <h1>Library</h1>
        <p>Pick up where you left off or open an EPUB or PDF.</p>
        <div className="page-actions">
          {latest ? <a href={`/read/${latest.sha256}`} onClick={follow} className="button">
            <BookOpen size={17} aria-hidden="true" />Open last book</a> :
            <button className="button" disabled><BookOpen size={17} aria-hidden="true" />Open last book</button>}
          <button className="button primary-button" onClick={openFile} disabled={importing}>
            <FolderOpen size={17} aria-hidden="true" />Open new book</button>
        </div>
      </div>
      {latest && <div className="library-last">
        <span>Last opened</span>
        <strong>{latest.title}</strong>
        {latest.author && <span>{latest.author}</span>}
      </div>}
    </section>
    <section className="library-shelf" aria-labelledby="saved-books">
      <div className="shelf-heading"><h2 id="saved-books">Saved books</h2><span>{books.length} {books.length === 1 ? "book" : "books"}</span></div>
      {status && <p className="muted" role="status">{status}</p>}
      {!books.length && (loading ? <p className="muted" role="status">Loading your library…</p> :
        <div className="library-empty">
          <LibraryBig size={25} aria-hidden="true" />
          <div><h3>No saved books</h3><p>Books you open are saved here automatically.</p></div>
          <a href="/read" onClick={follow} className="button">Try the sample</a>
        </div>)}
      <ul className="shelf-list">{books.map(book => <li key={book.sha256}>
        <div className="book-format" aria-hidden="true"><BookOpen size={18} />{book.format.toUpperCase()}</div>
        <div className="shelf-book">
          <h3>{book.title}</h3>
          <div>{book.author && <span>{book.author}</span>}
            <span className="reading-state" data-state={book.readingStatus}>{statusNames[book.readingStatus]}</span>
            {signedIn && !book.remoteId && <span>{syncing.has(book.sha256) ? "Syncing…" : "Saved on this device"}</span>}
          </div>
        </div>
        <div className="shelf-actions">
          <IconButton icon={Settings2} label={`Book settings for ${book.title}`} disabled={syncing.has(book.sha256)}
            onClick={() => setSettings(book)} />
          <a href={`/read/${book.sha256}?view=annotations`} className="button icon-button" onClick={follow}
            aria-label={`Highlights and notes for ${book.title}`} title="Highlights and notes">
            <NotebookPen size={19} aria-hidden="true" /></a>
          <a href={`/read/${book.sha256}`} className="button shelf-continue" onClick={follow}
            aria-label={`${book.readingStatus === "new" ? "Start reading" : "Continue reading"} ${book.title}`}>
            {book.readingStatus === "new" ? "Start reading" : "Continue reading"}</a>
        </div>
      </li>)}</ul>
    </section>
    {settings && <BookSettings book={settings} rename={rename} remove={remove} close={() => setSettings(undefined)} />}
  </main>;
}

function BookSettings({ book, rename, remove, close }: {
  book: ShelfBook; rename: (book: ShelfBook, title: string) => Promise<void>;
  remove: (book: ShelfBook) => Promise<void>; close: () => void;
}) {
  const [title, setTitle] = useState(book.title);
  const [confirm, setConfirm] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setWorking(true);
    setError("");
    try {
      if (confirm) await remove(book);
      else await rename(book, title.trim());
      close();
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setWorking(false); }
  }

  return <Dialog title={confirm ? "Delete book?" : "Book settings"} onClose={close}>
    <form className="fields" onSubmit={submit}>
      {confirm ? <p>Remove <strong>{book.title}</strong> and its saved reading position from your library?</p> :
        <label>Book title<input value={title} onChange={event => setTitle(event.target.value)} maxLength={300} required /></label>}
      {error && <div role="alert" className="inline-error">{error}</div>}
      <div className="page-actions">
        {confirm ? <>
          <button type="button" className="button" disabled={working} onClick={() => { setConfirm(false); setError(""); }}>Cancel</button>
          <button className="button danger-button" disabled={working}>{working ? "Deleting…" : "Delete book"}</button>
        </> : <>
          <button className="button primary-button" disabled={working || !title.trim() || title.trim() === book.title}>Save title</button>
          <button type="button" className="button danger-button" disabled={working}
            onClick={event => { event.preventDefault(); setConfirm(true); setError(""); }}>
            <Trash2 size={17} aria-hidden="true" />Delete book</button>
        </>}
      </div>
    </form>
  </Dialog>;
}
