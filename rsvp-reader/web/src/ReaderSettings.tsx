import { Keyboard } from "lucide-react";
import type { Preferences } from "./preferences";
import { Dialog } from "./ui";

export function ReaderSettings({ preferences, change, follow, close }: {
  preferences: Preferences;
  change: (value: Partial<Preferences>) => void;
  follow: (enabled: boolean) => void;
  close: () => void;
}) {
  return <Dialog title="Reader settings" className="reader-settings" onClose={close}>
    <div className="settings-sections">
      <section aria-labelledby="settings-playback">
        <h3 id="settings-playback">Playback</h3>
        <div className="fields settings-grid">
          <label>Word alignment<select value={preferences.alignment} onChange={event =>
            change({ alignment: event.target.value as Preferences["alignment"] })}>
            <option value="orp">ORP anchor</option><option value="centered">Centered</option>
          </select></label>
          <label>Timing<select value={preferences.timing} onChange={event =>
            change({ timing: event.target.value as Preferences["timing"] })}>
            <option value="fixed">Fixed</option><option value="adaptive">Adaptive</option>
          </select></label>
          <label className="size-setting"><span>Word size <output>{preferences.wordSize} px</output></span>
            <input type="range" min="36" max="100" value={preferences.wordSize} onChange={event =>
              change({ wordSize: Number(event.target.value) })} />
          </label>
        </div>
      </section>
      <section aria-labelledby="settings-book">
        <h3 id="settings-book">Book view</h3>
        <div className="fields">
          <label>Selection type<select value={preferences.selectionMode} onChange={event =>
            change({ selectionMode: event.target.value as Preferences["selectionMode"] })}>
            <option value="sentence">Sentence</option><option value="paragraph">Paragraph</option>
          </select></label>
          <label className="follow-setting">
            <span>Follow text<small id="follow-text-hint">Center the active passage during playback.</small></span>
            <input type="checkbox" role="switch" aria-label="Follow text" checked={preferences.follow}
              aria-describedby="follow-text-hint"
              onChange={event => follow(event.target.checked)} />
          </label>
        </div>
      </section>
      <section aria-labelledby="settings-shortcuts">
        <div className="shortcut-heading">
          <h3 id="settings-shortcuts"><Keyboard size={17} aria-hidden="true" />Keyboard shortcuts</h3>
          <span aria-label={`Current speed ${preferences.wpm} words per minute`}>{preferences.wpm} WPM</span>
        </div>
        <dl className="shortcut-guide">
          <div><dt>Play or pause</dt><dd><kbd>Space</kbd></dd></div>
          <div><dt>Previous or next word</dt><dd aria-label="Arrow keys"><kbd>←</kbd><kbd>↑</kbd><kbd>↓</kbd><kbd>→</kbd></dd></div>
          <div><dt>Previous or next sentence</dt><dd><kbd>Shift</kbd><span>+</span><kbd>Arrow</kbd></dd></div>
          <div><dt>Slower</dt><dd><kbd>Shift</kbd><span>+</span><kbd aria-label="Comma">, <span aria-hidden="true">&lt;</span></kbd></dd></div>
          <div><dt>Faster</dt><dd><kbd>Shift</kbd><span>+</span><kbd aria-label="Period">. <span aria-hidden="true">&gt;</span></kbd></dd></div>
          <div><dt>Cue from the focused book pane</dt><dd><kbd>Enter</kbd></dd></div>
          <div><dt>Move focus between controls</dt><dd><kbd>Tab</kbd></dd></div>
          <div><dt>Close a dialog</dt><dd><kbd>Esc</kbd></dd></div>
        </dl>
      </section>
    </div>
  </Dialog>;
}
