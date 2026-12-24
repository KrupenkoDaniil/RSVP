import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const sample = fileURLToPath(new URL("../public/books/the-measure-of-light.epub", import.meta.url));
const source = (page: Page) => page.getByLabel("Book text", { exact: true });
const beat = (page: Page) => page.getByTestId("current-word");
const highlighted = (page: Page) => page.evaluate(() =>
  Array.from(CSS.highlights.get("rsvp-passage") ?? [], range => range.toString()).join("").trim());
const centeringError = (page: Page) => page.evaluate(() => {
  const port = document.querySelector(".book-scroll")!.getBoundingClientRect();
  const lines = Array.from(CSS.highlights.get("rsvp-passage") ?? [])
    .filter(range => range instanceof Range).flatMap(range => Array.from(range.getClientRects()));
  if (!lines.length) return Infinity;
  const top = Math.min(...lines.map(line => line.top));
  const bottom = Math.max(...lines.map(line => line.bottom));
  return Math.abs((top + bottom - port.top - port.bottom) / 2);
});

async function importFile(page: Page, file: string) {
  await page.getByLabel("Choose an EPUB or PDF").setInputFiles(file);
}

async function openContents(page: Page, name: string) {
  await page.getByRole("button", { name: "Contents", exact: true }).click();
  await page.getByRole("button", { name, exact: true }).click();
}

async function settings(page: Page) {
  await page.getByRole("button", { name: "Reader settings" }).click();
  return page.getByRole("dialog", { name: "Reader settings" });
}

test.beforeEach(async ({ page }) => {
  await page.goto("/read");
  await expect(page.getByRole("heading", { name: "The Measure of Light", exact: true })).toBeVisible();
});

test("EPUB front matter, repeated styled sentence and independent browsing", async ({ page }, testInfo) => {
  await importFile(page, sample);
  await expect(source(page).getByText("A short story about Nora and a day by the harbor.")).toBeVisible();
  await page.getByRole("button", { name: "Start of text" }).click();
  await expect(source(page).getByRole("heading", { name: "The first quiet hour" })).toBeVisible();
  await openContents(page, "Across the breakwater");
  await expect(source(page).getByRole("heading", { name: "Across the breakwater" })).toBeVisible();
  await page.getByLabel("Pace").selectOption("60");
  await source(page).getByText("notebook", { exact: true }).click();
  await expect(beat(page)).toHaveAttribute("aria-label", "She");
  await expect.poll(() => highlighted(page)).toBe("She had brought a notebook to record small changes.");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();

  if (testInfo.project.name !== "mobile-chromium") {
    const progress = page.getByRole("slider", { name: "Reading position" });
    const before = Number(await progress.inputValue());
    await page.getByRole("button", { name: "Side by side" }).click();
    await expect(page.locator(".workspace")).toHaveAttribute("data-layout", "side");
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    expect(Number(await progress.inputValue())).toBeGreaterThanOrEqual(before);
    await page.getByRole("button", { name: "Stacked", exact: true }).click();
  }

  const browseSettings = await settings(page);
  await browseSettings.getByRole("switch", { name: "Follow text" }).uncheck();
  await browseSettings.getByRole("button", { name: "Close dialog" }).click();
  await openContents(page, "The first quiet hour");
  await expect(source(page).getByRole("heading", { name: "The first quiet hour" })).toBeVisible();
  await page.getByRole("button", { name: "Jump to current word" }).click();
  await expect(source(page).getByRole("heading", { name: "Across the breakwater" })).toBeVisible();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect.poll(() => highlighted(page)).toBe("She had brought a notebook to record small changes.");
  const followSettings = await settings(page);
  await followSettings.getByRole("switch", { name: "Follow text" }).check();
  await followSettings.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Next sentence", exact: true }).click();
  await expect(beat(page)).toHaveAttribute("aria-label", "This");
  await expect.poll(() => highlighted(page)).toMatch(/^This /);
});

test("Russian text, keyboard steps and EPUB content isolation", async ({ page }) => {
  const external: string[] = [];
  page.on("request", request => { if (request.url().includes("example.invalid")) external.push(request.url()); });
  await importFile(page, fixture("russian.epub"));
  await expect(page.getByRole("heading", { name: "Записки у моря", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Start of text" }).click();
  await source(page).getByText("берегу", { exact: true }).click();
  await expect(beat(page)).toHaveAttribute("aria-label", "На");
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  await source(page).focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect(beat(page)).toHaveAttribute("aria-label", "Тогда");
  await expect.poll(() => highlighted(page)).toBe("Тогда на маяке зажёгся свет.");
  await page.keyboard.press("ArrowRight");
  await expect(beat(page)).toHaveAttribute("aria-label", "на");
  expect(external).toEqual([]);
  await expect(page.locator("body")).not.toHaveAttribute("data-injected", "yes");

  const selectionSettings = await settings(page);
  await selectionSettings.getByLabel("Selection type").selectOption("paragraph");
  await selectionSettings.getByRole("button", { name: "Close dialog" }).click();
  await expect.poll(() => highlighted(page)).toBe("На берегу сгущались сумерки. Тогда на маяке зажёгся свет.");
  await source(page).getByText("берегу", { exact: true }).evaluate(span => {
    const range = document.createRange();
    range.selectNodeContents(span);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
  });
  await source(page).press("Enter");
  await expect(beat(page)).toHaveAttribute("aria-label", "На");
  await page.reload();
  await expect((await settings(page)).getByLabel("Selection type")).toHaveValue("paragraph");
});

test("PDF illustrations appear between text blocks and playback skips them", async ({ page }) => {
  await importFile(page, fixture("illustrated.pdf"));
  const readingPane = source(page);
  const image = readingPane.getByRole("img", { name: "Illustration on page 1" });
  await expect(image).toBeVisible();
  const pixels = await image.evaluate(async (element: HTMLImageElement) => {
    await element.decode();
    const context = document.createElement("canvas").getContext("2d")!;
    context.drawImage(element, 0, 0, 1, 1);
    return Array.from(context.getImageData(0, 0, 1, 1).data);
  });
  expect(pixels).toEqual([255, 53, 0, 255]);
  const before = readingPane.getByText("Before the image.", { exact: true });
  const after = readingPane.getByText("After the image.", { exact: true });
  expect((await before.boundingBox())!.y).toBeLessThan((await image.boundingBox())!.y);
  expect((await image.boundingBox())!.y).toBeLessThan((await after.boundingBox())!.y);
  await page.getByLabel("Pace").selectOption("240");
  await before.click();
  await image.click();
  const preview = page.getByRole("dialog", { name: "Illustration on page 1" });
  await expect(preview.getByRole("img")).toBeVisible();
  await page.mouse.click(3, 3);
  await expect(preview).toHaveCount(0);
  await expect(beat(page)).toHaveAttribute("aria-label", "Before");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(beat(page)).toHaveAttribute("aria-label", "After");
});

test("PDF vector diagrams render inline, open in an accessible preview and stay out of playback", async ({ page }) => {
  await importFile(page, fixture("diagrams.pdf"));
  const readingPane = source(page);
  const images = readingPane.getByRole("img", { name: "Diagram on page 1" });
  await expect(images).toHaveCount(2);
  const diagram = images.first();
  const color = await diagram.evaluate(async (element: HTMLImageElement) => {
    await element.decode();
    const context = document.createElement("canvas").getContext("2d")!;
    context.drawImage(element, 0, 0);
    const x = Math.floor(element.naturalWidth * .18);
    const y = Math.floor(element.naturalHeight * .56);
    return Array.from(context.getImageData(x, y, 1, 1).data);
  });
  expect(color).toEqual([0, 76, 230, 255]);
  const prose = readingPane.getByText("Before the diagrams.", { exact: true });
  const middle = readingPane.getByText("Between the diagrams.", { exact: true });
  expect((await prose.boundingBox())!.y).toBeLessThan((await diagram.boundingBox())!.y);
  expect((await diagram.boundingBox())!.y).toBeLessThan((await middle.boundingBox())!.y);
  expect((await middle.boundingBox())!.y).toBeLessThan((await images.last().boundingBox())!.y);

  await page.getByLabel("Pace").selectOption("240");
  await prose.click();
  const opener = readingPane.getByRole("button", { name: "Preview diagram on page 1" }).first();
  await opener.press("Space");
  const preview = page.getByRole("dialog", { name: "Diagram on page 1" });
  await expect(preview.getByRole("img")).toBeVisible();
  await expect(preview.getByRole("button", { name: "Close dialog" })).toBeFocused();
  const box = (await preview.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThan(2);
  expect(Math.abs(box.y + box.height / 2 - viewport.height / 2)).toBeLessThan(2);
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect(beat(page)).toHaveAttribute("aria-label", "Before");
  for (const word of ["the", "diagrams.", "Between"]) {
    await page.keyboard.press("ArrowRight");
    await expect(beat(page)).toHaveAttribute("aria-label", word);
  }
});

test("PDF tagged headings, source selection and column order", async ({ page }) => {
  await importFile(page, fixture("tagged-columns.pdf"));
  await expect(page.getByRole("heading", { name: "Harbor Field Notes" })).toBeVisible();
  await openContents(page, "Chapter 1");
  await expect(source(page).getByRole("heading", { name: "Chapter 1" })).toBeVisible();
  await expect(source(page).locator("canvas")).toHaveCount(0);
  const left = source(page).getByText("Left column ends with harbor.", { exact: true });
  const right = source(page).getByText("Right column opens here.", { exact: true });
  await expect(left).toHaveAttribute("data-source", /\d+/);
  expect(Number(await left.getAttribute("data-source"))).toBeLessThan(Number(await right.getAttribute("data-source")));
  expect((await left.boundingBox())!.y).toBeLessThan((await right.boundingBox())!.y);
  await page.getByLabel("Pace").selectOption("300");
  await left.click();
  await expect(beat(page)).toHaveAttribute("aria-label", "Left");
  await expect.poll(() => highlighted(page)).toBe("Left column ends with harbor.");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  // Each word lasts 200 ms. Default assertion backoff can skip the entire word.
  for (const word of ["harbor.", "Right"]) {
    await expect.poll(() => beat(page).getAttribute("aria-label"), { intervals: [40] }).toBe(word);
  }
  await expect.poll(() => centeringError(page)).toBeLessThan(3);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect.poll(() => highlighted(page)).toBe("Right column opens here.");
  const selectionStyle = await right.evaluate(span => {
    const range = document.createRange();
    range.selectNodeContents(span);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    const selected = getComputedStyle(span, "::selection");
    return { native: window.getSelection()!.toString(), foreground: selected.color,
      background: selected.backgroundColor, normalColor: getComputedStyle(span).color };
  });
  expect(selectionStyle.native).toBe("Right column opens here.");
  expect(selectionStyle.foreground).not.toBe(selectionStyle.normalColor);
  expect(selectionStyle.background).not.toBe(selectionStyle.foreground);
  await expect.poll(() => highlighted(page)).toBe("Right column opens here.");
  await page.getByRole("button", { name: "Jump to current word" }).click();
  await expect(right).toBeVisible();
});

test("page shortcuts work after using controls and Tab alone shows the book focus ring", async ({ page }) => {
  const pace = page.getByLabel("Pace");
  await pace.selectOption("60");
  await pace.focus();
  await page.keyboard.press("ArrowDown");
  await expect(beat(page)).toHaveAttribute("aria-label", "first");
  await expect(pace).toHaveValue("60");
  await page.keyboard.press("Shift+ArrowRight");
  await expect(beat(page)).toHaveAttribute("aria-label", "Morning");
  await page.keyboard.press("ArrowUp");
  await expect(beat(page)).toHaveAttribute("aria-label", "hour");
  await page.keyboard.press("Shift+ArrowLeft");
  await expect(beat(page)).toHaveAttribute("aria-label", "The");
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();

  await source(page).getByText("notebook", { exact: true }).click();
  await page.keyboard.press("ArrowRight");
  await expect(source(page)).toHaveCSS("outline-style", "none");
  await page.getByRole("button", { name: "Jump to current word" }).focus();
  await page.keyboard.press("Tab");
  await expect(source(page)).toBeFocused();
  await expect(source(page)).toHaveCSS("outline-style", "solid");
});

test("playback centers both the sentence and the paragraph and holds position when paused", async ({ page }) => {
  await page.getByLabel("Pace").selectOption("60");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(() => centeringError(page)).toBeLessThan(3);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  const readerSettings = await settings(page);
  await readerSettings.getByLabel("Selection type").selectOption("paragraph");
  await readerSettings.getByRole("button", { name: "Close dialog" }).click();
  await source(page).getByText("notebook", { exact: true }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(() => centeringError(page)).toBeLessThan(3);
  await expect.poll(() => highlighted(page)).toContain("the direction of the wind");
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect.poll(() => centeringError(page)).toBeLessThan(3);
});

test("settings contain book options and guide, and Shift with comma or period changes WPM", async ({ page }) => {
  const pace = page.getByLabel("Pace");
  await expect(page.getByLabel("Selection type")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reader settings" })).toHaveText("");
  const readerSettings = await settings(page);
  await expect(readerSettings.getByRole("switch", { name: "Follow text" })).toBeChecked();
  await expect(readerSettings.getByRole("heading", { name: "Keyboard shortcuts" })).toBeVisible();
  await expect(readerSettings.getByText("Slower", { exact: true })).toBeVisible();
  await expect(readerSettings.getByText("Faster", { exact: true })).toBeVisible();
  await readerSettings.getByRole("button", { name: "Close dialog" }).click();
  await pace.focus();
  await page.keyboard.press("Shift+Period");
  await expect(pace).toHaveValue("360");
  await page.keyboard.press("Shift+Comma");
  await expect(pace).toHaveValue("300");
  await pace.selectOption("60");
  await page.keyboard.press("Shift+Comma");
  await expect(pace).toHaveValue("60");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.keyboard.press("Shift+Period");
  await expect(pace).toHaveValue("120");
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
});

test("selecting text shows contextual controls and saves a highlight and note across a reload", async ({ page }, testInfo) => {
  const actions = page.getByRole("group", { name: "Selected text actions" });
  const word = source(page).locator("[data-source]").filter({ hasText: /^notebook$/ });
  await expect(actions).toHaveCount(0);
  await word.scrollIntoViewIfNeeded();
  if (testInfo.project.name === "mobile-chromium") {
    await word.evaluate(span => {
      const range = document.createRange();
      range.selectNodeContents(span);
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
    });
  } else {
    const rect = (await word.boundingBox())!;
    await page.mouse.move(rect.x + 1, rect.y + rect.height / 2);
    await page.mouse.down();
    await page.mouse.move(rect.x + rect.width - 1, rect.y + rect.height / 2, { steps: 12 });
    await page.mouse.up();
  }
  await expect(actions).toBeVisible();
  await expect(actions.getByRole("button", { name: "Save highlight" })).toHaveText("");
  await expect(actions.getByRole("button", { name: "Add note" })).toHaveText("");
  await expect.poll(() => page.evaluate(() => window.getSelection()!.toString())).toBe("notebook");
  const placement = await actions.evaluate(toolbar => {
    const selection = window.getSelection()!.getRangeAt(0).getBoundingClientRect();
    const controls = toolbar.getBoundingClientRect();
    return { insideViewport: controls.left >= 0 && controls.right <= window.innerWidth,
      belowWhenRoom: selection.bottom + 64 > window.innerHeight || controls.top >= selection.bottom };
  });
  expect(placement).toEqual({ insideViewport: true, belowWhenRoom: true });
  const selection = await word.evaluate(span => {
    const selected = getComputedStyle(span, "::selection");
    return { foreground: selected.color, background: selected.backgroundColor };
  });
  expect(selection).toEqual({ foreground: "rgb(36, 24, 8)", background: "rgb(243, 203, 121)" });
  await actions.getByRole("button", { name: "Save highlight" }).click();
  await expect(actions).toHaveCount(0);
  const savedText = () => page.evaluate(() => Array.from(CSS.highlights.get("rsvp-saved") ?? [],
    range => range.toString()).join(""));
  await expect.poll(savedText).toBe("notebook");
  await word.evaluate(span => {
    const range = document.createRange();
    range.selectNodeContents(span);
    window.getSelection()!.addRange(range);
  });
  await actions.getByRole("button", { name: "Add note" }).click();
  const editor = page.getByRole("dialog", { name: "Add note" });
  await expect(editor.getByRole("textbox", { name: "Note" })).toBeFocused();
  await editor.getByRole("textbox", { name: "Note" }).pressSequentially("Keep this detail");
  await editor.getByRole("textbox", { name: "Note" }).press("ArrowLeft");
  await expect(editor.getByRole("textbox", { name: "Note" })).toHaveValue("Keep this detail");
  await editor.getByRole("button", { name: "Save note" }).click();
  await expect(editor).toHaveCount(0);

  await page.reload();
  await expect.poll(savedText).toBe("notebook");
  await page.getByRole("button", { name: "Highlights and notes" }).click();
  const list = page.getByRole("dialog", { name: "Highlights and notes" });
  await expect(list.getByText("Keep this detail", { exact: true })).toBeVisible();
  await list.getByRole("button", { name: /notebook/ }).click();
  await expect(list).toHaveCount(0);
  await expect(word).toBeInViewport();
});

test("annotation tabs filter quote-only and note-only entries and retain the selected tab while editing", async ({ page }) => {
  await page.getByRole("button", { name: "Highlights and notes" }).click();
  const list = page.getByRole("dialog", { name: "Highlights and notes" });
  await expect(list.getByRole("tab", { name: "All" })).toBeFocused();
  await expect(list.getByText("No saved annotations")).toBeVisible();
  await list.getByRole("button", { name: "Close dialog" }).click();
  for (const [word, action] of [["notebook", "Save highlight"], ["Morning", "Add note"]] as const) {
    const text = source(page).locator("[data-source]").filter({ hasText: new RegExp(`^${word}`) }).first();
    await text.scrollIntoViewIfNeeded();
    await text.evaluate((span, length) => {
      const range = document.createRange();
      range.setStart(span.firstChild!, 0);
      range.setEnd(span.firstChild!, length);
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
    }, word.length);
    await page.getByRole("group", { name: "Selected text actions" }).getByRole("button", { name: action }).click();
  }
  let note = page.getByRole("dialog", { name: "Add note" });
  await note.getByRole("textbox", { name: "Note" }).fill("A useful observation.");
  await note.getByRole("button", { name: "Save note" }).click();
  await page.getByRole("button", { name: "Highlights and notes" }).click();
  await expect(list.getByRole("tabpanel").getByRole("listitem")).toHaveCount(2);
  await list.getByRole("tab", { name: "All" }).press("ArrowRight");
  await expect(list.getByRole("tab", { name: "Quotes" })).toBeFocused();
  await expect(list.getByRole("tab", { name: "Quotes" })).toHaveAttribute("aria-selected", "true");
  await expect(list.getByRole("tabpanel").getByText("notebook")).toBeVisible();
  await expect(list.getByText("A useful observation.")).toHaveCount(0);
  await list.getByRole("tab", { name: "Quotes" }).press("End");
  await expect(list.getByRole("tab", { name: "Notes" })).toBeFocused();
  await expect(list.getByText("A useful observation.")).toBeVisible();
  await expect(list.getByText("notebook")).toHaveCount(0);
  await list.getByRole("button", { name: "Edit note" }).click();
  note = page.getByRole("dialog", { name: "Edit note" });
  await note.getByRole("textbox", { name: "Note" }).fill("An updated note.");
  await note.getByRole("button", { name: "Save note" }).click();
  await expect(list.getByRole("tab", { name: "Notes" })).toHaveAttribute("aria-selected", "true");
  await expect(list.getByText("An updated note.")).toBeVisible();
});

test("long PDFs scroll continuously and mount nearby pages on demand", async ({ page }) => {
  await importFile(page, fixture("long-scroll.pdf"));
  await expect(page.getByRole("heading", { name: "A Long Walk" })).toBeVisible();
  const book = source(page);
  const pages = book.getByRole("article");
  await expect(book.getByRole("article", { name: "Page 1", exact: true })).toBeVisible();
  expect(await pages.count()).toBeLessThan(15);
  await book.evaluate(element => { element.scrollTop = element.scrollHeight / 3; });
  await expect(book.getByRole("article", { name: "Page 1", exact: true })).toHaveCount(0);
  expect(await pages.count()).toBeLessThan(15);
  await openContents(page, "Chapter 2");
  const current = book.getByRole("article", { name: "Page 40", exact: true });
  await expect(current).toBeInViewport();
  await current.getByText("Last line on page 40.", { exact: true }).click();
  await expect(beat(page)).toHaveAttribute("aria-label", "Last");
  await page.getByRole("button", { name: "Next sentence", exact: true }).click();
  await expect(beat(page)).toHaveAttribute("aria-label", "Entry");
  await expect.poll(() => highlighted(page)).toBe("Entry 41 opens with a view of the harbor.");
  await expect(book.getByRole("article", { name: "Page 41", exact: true })).toBeInViewport();
  expect(await pages.count()).toBeLessThan(15);
  await page.getByRole("button", { name: "Next word", exact: true }).click();
  await expect(beat(page)).toHaveAttribute("aria-label", "41");
  await importFile(page, fixture("long-scroll.pdf"));
  await expect(book.getByRole("article", { name: "Page 41", exact: true })).toBeInViewport();
  await expect(beat(page)).toHaveAttribute("aria-label", "41");
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  await expect.poll(() => highlighted(page)).toBe("Entry 41 opens with a view of the harbor.");
});

test("a PDF highlight can span consecutive pages", async ({ page }) => {
  await importFile(page, fixture("long-scroll.pdf"));
  const book = source(page);
  await book.getByText("Last line on page 1.", { exact: true }).scrollIntoViewIfNeeded();
  await book.evaluate(element => {
    const last = element.querySelector('[data-unit="0"] p:last-child [data-source]')!.firstChild!;
    const first = element.querySelector('[data-unit="1"] p:first-of-type [data-source]')!.firstChild!;
    const range = document.createRange();
    range.setStart(last, last.textContent!.indexOf("page"));
    range.setEnd(first, "Entry 2".length);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
  });
  await page.getByRole("button", { name: "Save highlight" }).click();
  await expect.poll(() => page.evaluate(() => Array.from(CSS.highlights.get("rsvp-saved") ?? [],
    range => range.toString()))).toEqual(["page 1.", "Entry 2"]);
});

test("PDF bookmarks work and invalid imports name the missing capability", async ({ page }) => {
  await importFile(page, fixture("selectable-no-navigation.pdf"));
  await expect(page.getByText(/missing usable chapter navigation/)).toBeVisible();
  await importFile(page, fixture("image-only.pdf"));
  await expect(page.getByText(/needs an extractable text layer/)).toBeVisible();
  await importFile(page, fixture("untagged-bookmark.pdf"));
  await expect(page.getByRole("heading", { name: "Harbor Field Notes" })).toBeVisible();
  await openContents(page, "Chapter 1");
  await expect(source(page).getByText("This page contains selectable words.")).toBeVisible();
});

test("layout fits the viewport and fixed playback cadence stays close to 240 WPM", async ({ page }, testInfo) => {
  if (testInfo.project.name === "mobile-chromium") await page.setViewportSize({ width: 393, height: 852 });
  await expect(page.getByRole("region", { name: "Playback" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Book content" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  const playback = (await page.getByRole("region", { name: "Playback" }).boundingBox())!;
  const pace = (await page.getByLabel("Pace").boundingBox())!;
  expect(pace.x + pace.width).toBeLessThan(playback.x + playback.width);
  await expect(page.getByText("Pace", { exact: true })).toHaveCount(0);
  const rail = page.getByRole("navigation", { name: "Book tools" }).getByRole("button");
  expect(await rail.evaluateAll(buttons => new Set(buttons.map(button => button.getBoundingClientRect().left)).size)).toBe(1);
  await expect(page.getByRole("button", { name: /read from here|select previous passage|select next passage/i })).toHaveCount(0);
  await page.getByLabel("Pace").selectOption("240");
  const intervals = await page.evaluate(async () => {
    const stage = document.querySelector(".stage")!;
    const button = document.querySelector<HTMLButtonElement>('[aria-label="Play"]')!;
    const times: number[] = [];
    let previous = stage.textContent;
    return new Promise<number[]>(resolve => {
      const observer = new MutationObserver(() => {
        if (stage.textContent === previous) return;
        previous = stage.textContent;
        times.push(performance.now());
        if (times.length !== 7) return;
        observer.disconnect();
        resolve(times.slice(1).map((time, index) => time - times[index]));
      });
      observer.observe(stage, { childList: true, subtree: true, characterData: true });
      button.click();
    });
  });
  const mean = intervals.reduce((sum, interval) => sum + interval, 0) / intervals.length;
  const max = Math.max(...intervals);
  testInfo.annotations.push({ type: "timing", description: `240 WPM: mean ${mean.toFixed(1)} ms, max ${max.toFixed(1)} ms` });
  expect(mean).toBeGreaterThan(205);
  expect(mean).toBeLessThan(300);
  expect(max).toBeLessThan(500);
});

test("side-by-side playback keeps the ORP anchor when shrinking long words", async ({ page }) => {
  await page.setViewportSize({ width: 840, height: 900 });
  await importFile(page, fixture("russian.epub"));
  await expect(page.getByRole("heading", { name: "Записки у моря", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Side by side" }).click();
  await page.getByRole("button", { name: "Start of text" }).click();
  await source(page).getByText("берегу", { exact: true }).click();
  const word = beat(page);
  await expect(word).toHaveAttribute("aria-label", "На");
  const preferredSize = await word.evaluate(element => getComputedStyle(element).fontSize);
  const nextWord = page.getByRole("button", { name: "Next word", exact: true });
  await nextWord.click();
  await nextWord.click();
  await expect(word).toHaveAttribute("aria-label", "сгущались");
  await expect(page.locator(".stage")).toHaveAttribute("data-orp", "true");
  await expect(word.locator(".pivot")).toHaveText("щ");
  await expect.poll(() => word.evaluate((element, preferredSize) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const rects = [...range.getClientRects()];
    const { left, right, height } = element.getBoundingClientRect();
    const pivot = element.querySelector(".pivot")!.getBoundingClientRect();
    const { fontSize, lineHeight } = getComputedStyle(element);
    return {
      oneLine: height <= parseFloat(lineHeight) + 1,
      fits: rects.every(rect => rect.left >= left && rect.right <= right),
      shrunk: parseFloat(fontSize) < parseFloat(preferredSize),
      anchored: Math.abs((pivot.left + pivot.right) / 2 - (left + right) / 2) < 1,
    };
  }, preferredSize)).toEqual({ oneLine: true, fits: true, shrunk: true, anchored: true });

  const displayedSize = () => word.evaluate(element => parseFloat(getComputedStyle(element).fontSize));
  const narrowSize = await displayedSize();
  await page.setViewportSize({ width: 1400, height: 900 });
  await expect.poll(displayedSize).toBeGreaterThan(narrowSize);
  await page.setViewportSize({ width: 840, height: 900 });
  await expect.poll(displayedSize).toBeCloseTo(narrowSize);
  await page.getByRole("button", { name: "Next sentence", exact: true }).click();
  await expect(word).toHaveAttribute("aria-label", "Тогда");
  await nextWord.click();
  await expect(word).toHaveAttribute("aria-label", "на");
  await expect(word).toHaveCSS("font-size", preferredSize);
});
