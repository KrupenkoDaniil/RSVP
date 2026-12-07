(() => {
  "use strict";

  const book = [
    {
      title: "The first quiet hour",
      paragraphs: [
        "Morning reached the harbor one window at a time. The baker opened his shutters before the lamps along the quay had gone out. From the end of the pier, Nora could watch the two kinds of light pass each other on the water.",
        "She had brought a notebook to record small changes. On the first page she wrote the date and the direction of the wind. Then she waited for something worth adding.",
        "A woman in a blue coat crossed the square carrying a basket of pears. She stopped at the pump, put the basket down, and drew a cup of water with the patience of someone who had nowhere else to be. Nora wrote that down, too.",
        "By seven, the boats had begun to leave. The smallest went last, its orange cabin catching the light just as it passed the breakwater. The day had changed completely, and she had seen it happen.",
      ],
    },
    {
      title: "Across the breakwater",
      paragraphs: [
        "She had brought a notebook to record small changes. This time she drew a line between the sea wall and the lighthouse, where the fishing boats became silhouettes. Beyond that line the water seemed quieter, though she knew it was only farther away.",
        "A gull dropped a shell on the stones and waited beside it. Nothing happened for a long moment. Then a second gull arrived and the first lost interest in the shell entirely.",
        "At noon the tide reached the lowest step of the old staircase. Nora put down her pencil and listened to the water moving through the hollows under the pier. She had never noticed how many different sounds it made.",
      ],
    },
    {
      title: "Light in the windows",
      paragraphs: [
        "The lamps came on before the harbor was dark. On the opposite shore a reader sat close to a window, turning a page every few moments. The light behind her made the rest of the house disappear.",
        "Nora walked back along the quay with the notebook tucked inside her coat. The wind had shifted, exactly as the baker said it would. She stopped once at the pump and looked back toward the water.",
        "At home she opened the notebook, read the first line again, and closed it. The details she had written down were still there. What she remembered most was the time between them.",
      ],
    },
  ];

  const byId = (id) => document.getElementById(id);
  const { tokenize, planDurations, createPlayer } = globalThis.rsvpPlayback;
  const sentenceSegmenter = new Intl.Segmenter("en", { granularity: "sentence" });
  const tokens = [];
  const sentencesById = new Map();

  for (const [chapterIndex, chapter] of book.entries()) {
    chapter.paragraphs = chapter.paragraphs.map((text, paragraphIndex) => {
      const words = tokenize(text);
      const paragraph = { sentences: [] };
      let cursor = 0;

      for (const { index, segment } of sentenceSegmenter.segment(text)) {
        const sentence = {
          id: chapterIndex + "-" + paragraphIndex + "-" + paragraph.sentences.length,
          chapterIndex,
          paragraph,
          text: segment,
          start: tokens.length,
          order: sentencesById.size,
        };
        paragraph.sentences.push(sentence);
        sentencesById.set(sentence.id, sentence);
        while (cursor < words.length && words[cursor].start < index + segment.length) {
          tokens.push({ ...words[cursor++], sentence });
        }
      }
      return paragraph;
    });
  }
  const sentences = [...sentencesById.values()];

  function firstSentence(chapterIndex) {
    return book[chapterIndex].paragraphs[0].sentences[0];
  }

  const iconPaths = {
    contents: "M4 5h2m4 0h10M4 12h2m4 0h10M4 19h2m4 0h10",
    notes: "M8 7H4v14h12v-4M8 3h12v14H8zM11 7h6m-6 4h6",
    start: "M4 5v14m5-14 11 7-11 7z",
    sentence: "M4 7h16M4 12h11m3 0h2M4 17h10",
    paragraph: "M11 4H9a4 4 0 0 0 0 8h2m0 8V4m5 16V4m-5 0h8",
    chevron: "m6 9 6 6 6-6",
    highlight: "m5 15 8-8 4 4-8 8H5zm8-8 3-3 4 4-3 3M4 21h14",
    addNote: "M5 3h10l4 4v14H5zM15 3v5h4m-7 2v7m-3-3.5h6",
    editNote: "M10 4H5v16h14v-5m-2-11 3 3-7 7-4 1 1-4z",
    follow: "M4 5h10M4 12h10M4 19h10m4-13v11m-3-3 3 3 3-3",
    locate: "M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm0 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM12 2v3m0 14v3M2 12h3m14 0h3",
    play: "M8 5l12 7-12 7z",
    pause: "M9 5v14m6-14v14",
    replay: "M4 11a8 8 0 1 1 2 6m-2-6V5m0 6h6",
  };

  function icon(name) {
    return '<svg class="tool-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="' +
      iconPaths[name] + '"/></svg>';
  }

  byId("playback-panel").innerHTML = [
    '<header class="playback-header"><h2>Playback</h2>',
    '<button type="button" class="button" id="settings">Word settings</button></header>',
    '<div class="stage" id="word-stage" aria-hidden="true"><div class="word" id="word">',
    '<span class="word-before" id="word-before"></span><span class="word-pivot" id="word-pivot"></span>',
    '<span class="word-after" id="word-after"></span></div></div>',
    '<div class="player-bottom"><div class="transport">',
    '<div class="transport-controls" aria-label="Playback controls" role="group">',
    '<button type="button" class="button icon-button" id="back-sentence" aria-label="Previous sentence" aria-keyshortcuts="Shift+ArrowLeft" title="Previous sentence (Shift+Left)"><span aria-hidden="true">«</span></button>',
    '<button type="button" class="button icon-button" id="back" aria-label="Previous word" title="Previous word"><span aria-hidden="true">←</span></button>',
    '<button type="button" class="button play-button" id="play" title="Play (Space)"><span id="play-icon">' +
      icon("play") + '</span><span id="play-label" class="sr-only">Play</span></button>',
    '<button type="button" class="button icon-button" id="next" aria-label="Next word" title="Next word"><span aria-hidden="true">→</span></button>',
    '<button type="button" class="button icon-button" id="next-sentence" aria-label="Next sentence" aria-keyshortcuts="Shift+ArrowRight" title="Next sentence (Shift+Right)"><span aria-hidden="true">»</span></button>',
    '</div><label class="pace-field" for="pace">Pace <select id="pace"></select></label></div>',
    '<div class="progress-row"><label class="sr-only" for="progress">Reading position</label>',
    '<input id="progress" type="range" min="0" value="0"><span id="word-counter"></span></div>',
    '<span id="playback-status" class="sr-only" role="status"></span></div>',
  ].join("");

  byId("book-panel").innerHTML = [
    '<header class="book-header"><div class="book-heading"><h2>The Measure of Light</h2>',
    '<p class="book-meta" id="chapter-meta"></p></div></header>',
    '<div class="book-tools"><nav class="book-navigation" aria-label="Book navigation">',
    '<button type="button" class="button icon-button" id="contents" aria-label="Contents" title="Contents">' + icon("contents") + '</button>',
    '<button type="button" class="button icon-button" id="notes" aria-label="Notes" title="Notes">' +
      icon("notes") + '<span id="note-count" class="note-count" aria-hidden="true" hidden></span></button></nav>',
    '<div class="book-actions"><button type="button" class="button icon-button button-accent" id="start-here" ' +
      'aria-label="Read from here" title="Read from here">' + icon("start") + '</button>',
    '<div class="button icon-button selection-tool" id="selection-tool" title="Selection type (Sentence)"><span id="selection-icon">' +
      icon("sentence") + '</span><span class="select-chevron">' + icon("chevron") + '</span>',
    '<select id="selection-mode" aria-label="Selection type"><option value="sentence">Sentence</option><option value="paragraph">Paragraph</option></select></div>',
    '<button type="button" class="button icon-button" id="highlight" aria-label="Highlight" title="Highlight" aria-pressed="false">' + icon("highlight") + '</button>',
    '<button type="button" class="button icon-button" id="add-note" aria-label="Add note" title="Add note">' + icon("addNote") + '</button>',
    '<div class="follow-tools"><label class="button icon-button follow-control" title="Follow text">' +
      '<input type="checkbox" id="follow"><span class="sr-only">Follow text</span>' + icon("follow") + '</label>',
    '<button type="button" class="button icon-button" id="find-word" aria-label="Jump to current word" title="Jump to current word">' +
      icon("locate") + '</button></div></div></div>',
    '<div class="book-scroll" id="book-scroll"><article class="book-text" id="book-text"></article></div>',
    '<footer class="chapter-nav"><button type="button" class="button" id="previous-chapter">Previous chapter</button>',
    '<span class="chapter-position" id="chapter-position"></span>',
    '<button type="button" class="button" id="next-chapter">Next chapter</button></footer>',
  ].join("");

  const storageKey = "rsvp-reader-layout-demo-v1";
  const saved = readSaved();
  const entry = document.body.dataset.entry;
  const layoutChoices = [...document.querySelectorAll("[data-layout-choice]")];
  const wide = window.matchMedia("(min-width: 761px)");
  const settings = {
    wpm: clampNumber(saved.wpm, 60, 900, 300),
    wordSize: clampNumber(saved.wordSize, 36, 100, 78),
    alignment: saved.alignment === "centered" ? "centered" : "orp",
    timing: saved.timing === "adaptive" ? "adaptive" : "fixed",
    follow: saved.follow !== false,
  };
  let layout = ["stacked", "side"].includes(saved.layouts?.[entry]) ? saved.layouts[entry] : entry;

  const highlights = new Set(Array.isArray(saved.highlights) ? saved.highlights.filter((id) => sentencesById.has(id)) : []);
  const notes = new Map();
  if (Array.isArray(saved.notes)) {
    for (const note of saved.notes) {
      if (sentencesById.has(note?.id) && typeof note.text === "string") {
        const kind = note.kind === "paragraph" ? "paragraph" : "sentence";
        notes.set(noteKey(note.id, kind), { ...note, kind });
      }
    }
  }

  const bookScroll = byId("book-scroll");
  const bookText = byId("book-text");
  const dialog = byId("workspace-dialog");
  const selectionMode = byId("selection-mode");
  const follow = byId("follow");
  const progress = byId("progress");
  const pace = byId("pace");
  const word = byId("word");
  const stage = byId("word-stage");
  const measure = document.createElement("canvas").getContext("2d");
  let renderedSentences = new Map();
  let shownChapter = -1;
  let selected = firstSentence(0);
  let frame = { index: 0, state: "ready" };
  let player;
  let stageWidth = 0;
  let stageHeight = 0;
  let noticeTimer;

  progress.max = tokens.length - 1;
  follow.checked = settings.follow;
  const paceOptions = new Set([60, 120, 180, 240, 300, 360, 420, 480, 600, 750, 900, settings.wpm]);
  for (const value of [...paceOptions].sort((left, right) => left - right)) {
    pace.add(new Option(value + " WPM", value));
  }
  pace.value = settings.wpm;

  function clampNumber(value, min, max, fallback) {
    return Number.isFinite(value) ? Math.round(Math.max(min, Math.min(max, value))) : fallback;
  }

  function readSaved() {
    try {
      const value = JSON.parse(localStorage.getItem(storageKey));
      return value && typeof value === "object" ? value : {};
    } catch {
      return {};
    }
  }

  function persist() {
    try {
      const previous = readSaved();
      localStorage.setItem(storageKey, JSON.stringify({
        ...settings,
        layouts: { ...previous.layouts, [entry]: layout },
        highlights: [...highlights],
        notes: [...notes.values()],
      }));
    } catch {
      // Keep the session usable when local storage is unavailable.
    }
  }

  function applyLayout() {
    const effective = wide.matches ? layout : "stacked";
    document.body.dataset.layout = effective;
    for (const button of layoutChoices) {
      const isSide = button.dataset.layoutChoice === "side";
      button.setAttribute("aria-pressed", String(button.dataset.layoutChoice === effective));
      button.disabled = isSide && !wide.matches;
      button.title = button.disabled ? "Available on wider screens" : "";
    }
  }

  function announce(message) {
    const notice = byId("notice");
    clearTimeout(noticeTimer);
    notice.textContent = message;
    notice.hidden = false;
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 2100);
  }

  function showChapter(index) {
    if (shownChapter === index) return;
    shownChapter = index;
    renderedSentences = new Map();
    const chapter = book[index];
    const heading = document.createElement("h1");
    heading.textContent = chapter.title;
    const content = document.createDocumentFragment();
    content.append(heading);

    for (const { sentences } of chapter.paragraphs) {
      const paragraph = document.createElement("p");
      for (const sentence of sentences) {
        const item = document.createElement("span");
        item.dataset.sentence = sentence.id;
        item.className = "sentence";
        item.tabIndex = -1;
        item.setAttribute("role", "button");
        item.textContent = sentence.text;
        paragraph.append(item);
        renderedSentences.set(sentence.id, item);
      }
      content.append(paragraph);
    }

    bookText.replaceChildren(content);
    bookScroll.scrollTop = 0;
    byId("chapter-meta").textContent = "Chapter " + (index + 1) + " of " + book.length;
    byId("chapter-position").textContent = (index + 1) + " / " + book.length;
    byId("previous-chapter").disabled = index === 0;
    byId("next-chapter").disabled = index === book.length - 1;
  }

  function selectedSentences() {
    return selectionMode.value === "paragraph" ? selected.paragraph.sentences : [selected];
  }

  function noteKey(id, kind) {
    return kind + ":" + id;
  }

  function paintBook() {
    const chosen = selectedSentences().map((sentence) => sentence.id);
    const active = tokens[frame.index].sentence.id;
    const firstVisible = renderedSentences.has(selected.id) ? selected.id : firstSentence(shownChapter).id;

    for (const [id, item] of renderedSentences) {
      const isSelected = chosen.includes(id);
      item.classList.toggle("is-selected", isSelected);
      item.classList.toggle("is-playing", frame.state === "playing" && id === active);
      item.classList.toggle("is-highlighted", highlights.has(id));
      item.classList.toggle("has-note", notes.has(noteKey(id, "sentence")) || notes.has(noteKey(id, "paragraph")));
      item.setAttribute("aria-pressed", String(isSelected));
      item.tabIndex = id === firstVisible ? 0 : -1;
    }

    const highlight = byId("highlight");
    const isHighlighted = chosen.every((id) => highlights.has(id));
    highlight.setAttribute("aria-pressed", String(isHighlighted));
    highlight.title = isHighlighted ? "Remove highlight" : "Highlight";

    const addNote = byId("add-note");
    const hasNote = notes.has(noteKey(chosen[0], selectionMode.value));
    const noteAction = hasNote ? "Edit note" : "Add note";
    if (addNote.title !== noteAction) {
      addNote.title = noteAction;
      addNote.setAttribute("aria-label", noteAction);
      addNote.innerHTML = icon(hasNote ? "editNote" : "addNote");
    }

    const selectionIcon = byId("selection-icon");
    if (selectionIcon.dataset.kind !== selectionMode.value) {
      selectionIcon.dataset.kind = selectionMode.value;
      selectionIcon.innerHTML = icon(selectionMode.value);
      byId("selection-tool").title = "Selection type (" + selectionMode.selectedOptions[0].textContent + ")";
    }

    byId("notes").setAttribute("aria-label", notes.size ? "Notes (" + notes.size + ")" : "Notes");
    const count = byId("note-count");
    count.hidden = notes.size === 0;
    count.textContent = notes.size ? String(notes.size) : "";
  }

  function reveal(sentence) {
    const item = renderedSentences.get(sentence.id);
    if (!item) return;
    const position = item.getBoundingClientRect();
    const viewport = bookScroll.getBoundingClientRect();
    if (position.top < viewport.top + 8 || position.bottom > viewport.bottom - 8) {
      bookScroll.scrollTop += position.top - viewport.top - 36;
    }
  }

  function drawWord() {
    const token = tokens[frame.index];
    word.dataset.alignment = settings.alignment;
    let size = stageHeight
      ? Math.min(settings.wordSize, Math.max(24, Math.floor((stageHeight - 28) / 1.12)))
      : settings.wordSize;

    if (measure && stageWidth) {
      measure.font = size + "px Georgia";
      const width = (text) => measure.measureText(text).width;
      const textWidth = settings.alignment === "orp"
        ? 2 * Math.max(width(token.prefix), width(token.suffix)) + width(token.pivot)
        : width(token.text);
      size = Math.floor(size * Math.min(1, Math.max(1, stageWidth - 30) / Math.max(1, textWidth)));
    }

    word.style.setProperty("--word-size", size + "px");
    stage.style.setProperty("--focus-gap", Math.round(size * .64) + "px");
    byId("word-before").textContent = settings.alignment === "orp" ? token.prefix : "";
    byId("word-pivot").textContent = settings.alignment === "orp" ? token.pivot : token.text;
    byId("word-after").textContent = settings.alignment === "orp" ? token.suffix : "";
  }

  function renderFrame(nextFrame) {
    const sentence = tokens[nextFrame.index].sentence;
    const changed = sentence !== tokens[frame.index].sentence || nextFrame.state !== frame.state;
    frame = nextFrame;
    drawWord();

    const playing = frame.state === "playing";
    const playLabel = byId("play-label");
    const action = playing ? "Pause" : frame.state === "finished" ? "Replay" : "Play";
    if (playLabel.textContent !== action) {
      playLabel.textContent = action;
      byId("play").title = action + " (Space)";
      byId("play-icon").innerHTML = icon(action.toLowerCase());
    }
    const status = byId("playback-status");
    const stateText = { playing: "Playing", paused: "Paused", finished: "End of book", ready: "Ready" }[frame.state];
    if (status.textContent !== stateText) status.textContent = stateText;
    progress.value = frame.index;
    progress.setAttribute("aria-valuetext", "Word " + (frame.index + 1) + " of " + tokens.length);
    byId("word-counter").textContent = (frame.index + 1) + " / " + tokens.length;
    byId("back").disabled = frame.index === 0;
    byId("next").disabled = frame.index === tokens.length - 1;
    byId("back-sentence").disabled = sentence.order === 0;
    byId("next-sentence").disabled = sentence.order === sentences.length - 1;

    if (playing && settings.follow && (changed || shownChapter !== sentence.chapterIndex)) {
      selected = sentence;
      showChapter(sentence.chapterIndex);
      reveal(sentence);
      paintBook();
    } else if (changed) {
      paintBook();
    }
  }

  function preparePlayer(index, resume = false) {
    player?.pause();
    let initialized = false;
    player = createPlayer(planDurations(tokens, settings.wpm, settings.timing), (nextFrame) => {
      if (initialized) renderFrame(nextFrame);
    });
    initialized = true;
    player.seek(index);
    if (resume) player.play();
  }

  function seek(index, focusSentence = false) {
    const safeIndex = Math.max(0, Math.min(tokens.length - 1, index));
    selected = tokens[safeIndex].sentence;
    showChapter(selected.chapterIndex);
    player.seek(safeIndex);
    paintBook();
    if (focusSentence) renderedSentences.get(selected.id)?.focus({ preventScroll: true });
    reveal(selected);
  }

  function selectSentence(sentence, focusSentence = false) {
    const start = selectionMode.value === "paragraph" ? sentence.paragraph.sentences[0].start : sentence.start;
    seek(start, focusSentence);
  }

  function moveSentence(direction) {
    const current = tokens[frame.index].sentence;
    const destination = sentences[current.order + direction];
    if (destination) seek(destination.start);
  }

  function findWord() {
    selected = tokens[frame.index].sentence;
    showChapter(selected.chapterIndex);
    paintBook();
    reveal(selected);
  }

  function togglePlayback() {
    if (frame.state === "playing") player.pause();
    else player.play();
  }

  function openDialog(title, contents) {
    player.pause();
    dialog.innerHTML = '<div class="dialog-inner"><header class="dialog-header"><h2 id="dialog-title"></h2>' +
      '<button type="button" id="close-dialog" class="button">Close</button></header>' + contents + "</div>";
    byId("dialog-title").textContent = title;
    byId("close-dialog").addEventListener("click", () => dialog.close());
    if (dialog.open) byId("close-dialog").focus();
    else dialog.showModal();
  }

  function openContents() {
    openDialog("Contents", '<ol class="dialog-list" id="chapter-list"></ol>');
    for (const [index, chapter] of book.entries()) {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button";
      button.textContent = (index + 1) + ". " + chapter.title;
      if (shownChapter === index) button.setAttribute("aria-current", "location");
      button.addEventListener("click", () => {
        dialog.close();
        seek(firstSentence(index).start);
      });
      item.append(button);
      byId("chapter-list").append(item);
    }
  }

  function openSettings() {
    openDialog("Word settings", [
      '<div class="settings-fields">',
      '<label for="word-size">Word size <span id="size-value"></span><input id="word-size" type="range" min="36" max="100" step="2"></label>',
      '<label for="alignment">Alignment <select id="alignment"><option value="orp">ORP alignment</option><option value="centered">Centered</option></select></label>',
      '<label for="timing">Timing <select id="timing"><option value="fixed">Fixed intervals</option><option value="adaptive">Extra time at boundaries</option></select></label>',
      '</div>',
    ].join(""));
    byId("word-size").value = settings.wordSize;
    byId("size-value").textContent = settings.wordSize + " px";
    byId("alignment").value = settings.alignment;
    byId("timing").value = settings.timing;
    byId("word-size").addEventListener("input", (event) => {
      settings.wordSize = event.target.valueAsNumber;
      byId("size-value").textContent = settings.wordSize + " px";
      drawWord();
      persist();
    });
    byId("alignment").addEventListener("change", (event) => {
      settings.alignment = event.target.value;
      drawWord();
      persist();
    });
    byId("timing").addEventListener("change", (event) => {
      settings.timing = event.target.value;
      preparePlayer(frame.index);
      persist();
    });
  }

  function editNote(id = selectedSentences()[0].id, kind = selectionMode.value) {
    const key = noteKey(id, kind);
    const anchor = sentencesById.get(id);
    const passage = kind === "paragraph" ? anchor.paragraph.sentences : [anchor];
    openDialog(notes.has(key) ? "Edit note" : "Add note", [
      '<blockquote id="note-excerpt"></blockquote>',
      '<form id="note-form"><label class="note-field" for="note-text">Note',
      '<textarea id="note-text" required maxlength="1200"></textarea></label>',
      '<div class="dialog-actions"><button class="button button-accent" type="submit">Save note</button></div></form>',
    ].join(""));
    byId("note-excerpt").textContent = passage.map((sentence) => sentence.text).join("").trim();
    const field = byId("note-text");
    field.value = notes.get(key)?.text ?? "";
    field.focus();
    byId("note-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const text = field.value.trim();
      if (!text) {
        field.setCustomValidity("Enter a note before saving.");
        field.reportValidity();
        return;
      }
      notes.set(key, { id, kind, text });
      persist();
      paintBook();
      dialog.close();
      announce("Note saved");
    });
    field.addEventListener("input", () => field.setCustomValidity(""));
  }

  function openNotes() {
    openDialog("Notes", '<div id="notes-list"></div>');
    const list = byId("notes-list");
    if (notes.size === 0) {
      list.innerHTML = '<p class="dialog-empty">Select a sentence or paragraph in the book to add a note.</p>';
      return;
    }

    for (const note of notes.values()) {
      const sentence = sentencesById.get(note.id);
      const item = document.createElement("section");
      item.className = "note-row";
      item.innerHTML = '<strong></strong><p></p><div class="dialog-actions">' +
        '<button type="button" class="button" data-action="go">Go to passage</button>' +
        '<button type="button" class="button" data-action="edit">Edit</button>' +
        '<button type="button" class="button" data-action="remove">Delete</button></div>';
      item.querySelector("strong").textContent = book[sentence.chapterIndex].title;
      item.querySelector("p").textContent = note.text;
      item.querySelector('[data-action="go"]').addEventListener("click", () => {
        dialog.close();
        selectionMode.value = note.kind;
        selectSentence(sentence, true);
      });
      item.querySelector('[data-action="edit"]').addEventListener("click", () => editNote(note.id, note.kind));
      item.querySelector('[data-action="remove"]').addEventListener("click", () => {
        if (!window.confirm("Delete this note?")) return;
        notes.delete(noteKey(note.id, note.kind));
        persist();
        paintBook();
        openNotes();
      });
      list.append(item);
    }
  }

  for (const button of layoutChoices) {
    button.addEventListener("click", () => {
      layout = button.dataset.layoutChoice;
      applyLayout();
      persist();
    });
  }
  wide.addEventListener("change", applyLayout);

  byId("play").addEventListener("click", togglePlayback);
  byId("start-here").addEventListener("click", () => {
    selectSentence(selected);
    player.play();
  });
  byId("settings").addEventListener("click", openSettings);
  byId("contents").addEventListener("click", openContents);
  byId("notes").addEventListener("click", openNotes);
  byId("add-note").addEventListener("click", () => editNote());
  byId("back").addEventListener("click", () => seek(frame.index - 1));
  byId("next").addEventListener("click", () => seek(frame.index + 1));
  byId("back-sentence").addEventListener("click", () => moveSentence(-1));
  byId("next-sentence").addEventListener("click", () => moveSentence(1));
  byId("previous-chapter").addEventListener("click", () => seek(firstSentence(shownChapter - 1).start));
  byId("next-chapter").addEventListener("click", () => seek(firstSentence(shownChapter + 1).start));
  byId("find-word").addEventListener("click", findWord);
  progress.addEventListener("input", () => seek(progress.valueAsNumber));
  selectionMode.addEventListener("change", () => selectSentence(selected));
  follow.addEventListener("change", () => {
    settings.follow = follow.checked;
    if (settings.follow) findWord();
    persist();
  });
  pace.addEventListener("change", () => {
    settings.wpm = Number(pace.value);
    preparePlayer(frame.index, frame.state === "playing");
    persist();
  });
  byId("highlight").addEventListener("click", () => {
    player.pause();
    const range = selectedSentences();
    const clear = range.every(({ id }) => highlights.has(id));
    for (const { id } of range) {
      if (clear) highlights.delete(id);
      else highlights.add(id);
    }
    paintBook();
    persist();
    announce(clear ? "Highlight removed" : "Highlight saved");
  });

  bookText.addEventListener("click", (event) => {
    const activeSelection = window.getSelection();
    const start = activeSelection?.rangeCount && !activeSelection.isCollapsed
      ? activeSelection.getRangeAt(0).startContainer : null;
    const selectionItem = (start?.nodeType === Node.ELEMENT_NODE ? start : start?.parentElement)?.closest("[data-sentence]");
    const target = selectionItem && bookText.contains(selectionItem)
      ? selectionItem : event.target.closest("[data-sentence]");
    if (target) selectSentence(sentencesById.get(target.dataset.sentence));
  });

  bookText.addEventListener("keydown", (event) => {
    const item = event.target.closest("[data-sentence]");
    if (!item) return;
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      selectSentence(sentencesById.get(item.dataset.sentence), true);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const sentence = sentencesById.get(item.dataset.sentence);
      const paragraphMode = selectionMode.value === "paragraph";
      const order = paragraphMode
        ? book[shownChapter].paragraphs.map((paragraph) => paragraph.sentences[0].id)
        : [...renderedSentences.keys()];
      const current = paragraphMode ? sentence.paragraph.sentences[0].id : sentence.id;
      const next = order.indexOf(current) + (event.key === "ArrowDown" ? 1 : -1);
      if (order[next]) selectSentence(sentencesById.get(order[next]), true);
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.repeat || dialog.open || event.ctrlKey || event.altKey || event.metaKey ||
      event.target.closest?.("button, input, select, textarea, a, [role=button]")) return;
    if (event.code === "Space") {
      event.preventDefault();
      togglePlayback();
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const direction = event.key === "ArrowLeft" ? -1 : 1;
      if (event.shiftKey) moveSentence(direction);
      else seek(frame.index + direction);
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) player.pause();
  });

  applyLayout();
  showChapter(0);
  stageWidth = stage.clientWidth;
  stageHeight = stage.clientHeight;
  preparePlayer(0);
  paintBook();
  new ResizeObserver(() => {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    if (width !== stageWidth || height !== stageHeight) {
      stageWidth = width;
      stageHeight = height;
      drawWord();
    }
  }).observe(stage);
})();
