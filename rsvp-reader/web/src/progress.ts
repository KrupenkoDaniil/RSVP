import { ApiError, api } from "./api";
import type { SavedProgress } from "./api";
import type { ReadingPosition } from "./positions";

function same(a: ReadingPosition | null | undefined, b: ReadingPosition | null | undefined) {
  return a?.unit === b?.unit && a?.offset === b?.offset && a?.sha256 === b?.sha256 &&
    a?.mappingVersion === b?.mappingVersion;
}

type Pending = { position: ReadingPosition; finished: boolean };

export class ProgressSync {
  private readonly key: string;
  private written?: string;
  private pending?: Pending;
  private inflight = false;
  private conflict?: SavedProgress;
  private closed = false;

  constructor(owner: string, readonly id: string, private saved: SavedProgress,
    private onConflict: (progress: SavedProgress | undefined) => void) {
    this.key = `rsvp-pending:${owner}:${id}`;
    try {
      const raw = localStorage.getItem(this.key);
      if (!raw) return;
      const { pending, saved } = JSON.parse(raw);
      if (!pending?.position || !Number.isInteger(saved?.revision)) return;
      this.saved = saved;
      this.pending = pending;
      this.written = raw;
    } catch { /* Continue in memory if storage is unavailable. */ }
  }

  private persist() {
    try {
      if (this.pending) {
        this.written = JSON.stringify({ pending: this.pending, saved: this.saved });
        localStorage.setItem(this.key, this.written);
      } else if (this.written && localStorage.getItem(this.key) === this.written) {
        localStorage.removeItem(this.key);
        this.written = undefined;
      }
    } catch { /* In-memory retries still work. */ }
  }

  get latest() { return this.pending?.position ?? this.saved.position; }

  refresh(saved: SavedProgress) {
    if (!this.pending && !this.inflight && !this.conflict && saved.revision > this.saved.revision) {
      this.saved = saved;
    }
  }

  get hasPending() { return Boolean(this.pending); }

  trackImport(position: ReadingPosition, finished = false) {
    // A new offline import never saw the remote revision. Let a duplicate return 409.
    if (this.saved.position && !same(this.saved.position, position) && !this.pending) {
      this.saved = { position: null, revision: 0, finished: false };
    }
    this.track(position, finished);
  }

  track(position: ReadingPosition, finished = false) {
    if (this.closed) return;
    finished = finished || Boolean(this.pending?.finished) || this.saved.finished;
    this.pending = same(position, this.saved.position) && finished === this.saved.finished && !this.inflight && !this.conflict
      ? undefined : { position, finished };
    this.persist();
  }

  flush = async () => {
    if (!this.pending || this.inflight || this.conflict || this.closed) return;
    const sent = this.pending;
    this.inflight = true;
    try {
      this.saved = await api.saveProgress(this.id, sent.position, this.saved.revision, sent.finished);
      if (this.pending === sent) this.pending = undefined;
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        const current = error.data as unknown as SavedProgress;
        if (same(current.position, sent.position) && (current.finished || !sent.finished)) {
          this.saved = current;
          if (this.pending === sent) this.pending = undefined;
        } else {
          this.conflict = current;
          if (!this.closed) this.onConflict(current);
        }
      }
    } finally {
      if (!this.closed && this.pending !== sent) this.persist();
      this.inflight = false;
    }
  };

  resolve(useDevice: boolean) {
    if (!this.conflict) return;
    this.saved = this.conflict;
    this.conflict = undefined;
    if (!useDevice) this.pending = undefined;
    this.persist();
    this.onConflict(undefined);
    if (useDevice) void this.flush();
  }

  discard() { this.pending = undefined; this.persist(); this.close(); }

  close() { this.closed = true; }
}
