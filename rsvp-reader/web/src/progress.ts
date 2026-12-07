import { ApiError, api } from "./api";
import type { SavedProgress } from "./api";
import type { ReadingPosition } from "./positions";

function same(a: ReadingPosition | null | undefined, b: ReadingPosition | null | undefined) {
  return a?.unit === b?.unit && a?.offset === b?.offset && a?.sha256 === b?.sha256 &&
    a?.mappingVersion === b?.mappingVersion;
}

export class ProgressSync {
  private pending?: ReadingPosition;
  private inflight = false;
  private conflict?: SavedProgress;
  private closed = false;

  constructor(readonly id: string, private saved: SavedProgress,
    private onConflict: (progress: SavedProgress | undefined) => void) {}

  get latest() { return this.pending ?? this.saved.position; }

  refresh(saved: SavedProgress) {
    if (!this.pending && !this.inflight && !this.conflict && saved.revision > this.saved.revision) {
      this.saved = saved;
    }
  }

  track(position: ReadingPosition) {
    this.pending = same(position, this.saved.position) && !this.inflight && !this.conflict ? undefined : position;
  }

  flush = async () => {
    if (!this.pending || this.inflight || this.conflict || this.closed) return;
    const sent = this.pending;
    this.inflight = true;
    try {
      this.saved = await api.saveProgress(this.id, sent, this.saved.revision);
      if (same(sent, this.pending)) this.pending = undefined;
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        const current = error.data as unknown as SavedProgress;
        if (same(current.position, sent)) {
          this.saved = current;
          if (same(sent, this.pending)) this.pending = undefined;
        } else {
          this.conflict = current;
          if (!this.closed) this.onConflict(current);
        }
      }
    } finally {
      this.inflight = false;
    }
  };

  resolve(useDevice: boolean) {
    if (!this.conflict) return;
    this.saved = this.conflict;
    this.conflict = undefined;
    if (!useDevice) this.pending = undefined;
    this.onConflict(undefined);
    if (useDevice) void this.flush();
  }

  close() { this.closed = true; }
}
