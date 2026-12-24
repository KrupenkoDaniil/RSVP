import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const mailDir = process.env.RSVP_E2E_MAIL_DIR;
const sample = fileURLToPath(new URL("../public/books/the-measure-of-light.epub", import.meta.url));
const beat = (page: Page) => page.getByTestId("current-word");
const password = "Foxglove+Ink_at_Stormpoint83";

async function enterCode(page: Page, email: string, previous: Set<string>) {
  const code = async () => {
    for (const file of await readdir(mailDir!).catch(() => [] as string[])) {
      if (previous.has(file)) continue;
      const message = await readFile(join(mailDir!, file), "utf8");
      if (!message.includes(`To: ${email}`)) continue;
      const match = /^([A-Z0-9][A-Z0-9 -]{3,18}[A-Z0-9])\r?$/m.exec(message);
      if (match) return match[1];
    }
    return "";
  };
  await expect.poll(code).not.toBe("");
  await page.getByRole("textbox", { name: "Email code", exact: true }).fill(await code());
  await page.getByRole("button", { name: "Verify code", exact: true }).click();
}

async function signIn(page: Page, email: string, create: boolean) {
  await page.goto("/account");
  if (create) {
    await page.getByRole("button", { name: "Create an account", exact: true }).click();
    await page.getByLabel("Name", { exact: true }).fill("RSVP Reader");
  }
  const previous = new Set(await readdir(mailDir!).catch(() => [] as string[]));
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: create ? "Create account" : "Sign in", exact: true }).click();
  if (create) await enterCode(page, email, previous);
  await expect(page.getByText(email, { exact: true })).toBeVisible();
}

test("the library saves imports and reading status across separate pages", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/library$/);
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  const pdf = fileURLToPath(new URL("./fixtures/untagged-bookmark.pdf", import.meta.url));
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open new book" }).click();
  await (await chooser).setFiles(pdf);
  await expect(beat(page)).toHaveAttribute("aria-label", "This");
  await expect(page).toHaveURL(/\/read\/[a-f0-9]{64}$/);
  const readingUrl = page.url();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(beat(page)).toHaveAttribute("aria-label", "words.");
  await expect(page.getByRole("button", { name: "Replay", exact: true })).toBeVisible();
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  await navigation.getByRole("link", { name: "Library" }).click();
  await expect(page.getByText("Finished", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Open last book" }).click();
  await expect(page).toHaveURL(readingUrl);
  await page.reload();
  await expect(beat(page)).toHaveAttribute("aria-label", "words.");
  await navigation.getByRole("link", { name: "Library" }).click();
  await page.getByRole("link", { name: "Highlights and notes for Harbor Field Notes" }).click();
  await expect(page.getByRole("dialog", { name: "Highlights and notes" })).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await navigation.getByRole("link", { name: "Library" }).click();
  await page.getByRole("button", { name: "Book settings for Harbor Field Notes" }).click();
  await page.getByLabel("Book title").fill("Harbor reference");
  await page.getByRole("button", { name: "Save title" }).click();
  await page.getByRole("link", { name: "Continue reading Harbor reference" }).click();
  await expect(page.getByRole("heading", { name: "Harbor reference" })).toBeVisible();
  await navigation.getByRole("link", { name: "Account" }).click();
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  await navigation.getByRole("link", { name: "Library" }).click();
  await page.getByRole("button", { name: "Book settings for Harbor reference" }).click();
  await page.getByRole("button", { name: "Delete book", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Delete book?" })).toBeVisible();
  await page.getByRole("button", { name: "Delete book", exact: true }).click();
  await expect(page.getByRole("heading", { name: "No saved books" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "No saved books" })).toBeVisible();
});

test("an account can update its photo, name and password", async ({ page }, testInfo) => {
  test.skip(!mailDir || testInfo.project.name !== "chrome", "Requires local Django with a file email backend.");
  const email = `profile-${randomUUID()}@example.net`;
  await signIn(page, email, true);
  await expect(page.getByRole("heading", { name: "Account settings" })).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("RSVP Reader");
  await page.getByLabel("Name", { exact: true }).fill("Harbor Reader");
  await page.getByLabel("Change photo").setInputFiles({
    name: "photo.png", mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XH2sAAAAASUVORK5CYII=", "base64"),
  });
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Profile saved.", { exact: true })).toBeVisible();
  await page.getByLabel("Current password", { exact: true }).fill(password);
  const changed = "Lantern-and-Fennel94!";
  await page.getByLabel("New password", { exact: true }).fill(changed);
  await page.getByRole("button", { name: "Change password", exact: true }).click();
  await expect(page.getByText("Password saved.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(changed);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Harbor Reader");
  const photo = page.getByRole("img", { name: "Profile photo", exact: true });
  await expect.poll(() => photo.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
});

test("private upload, second-device restore and stale offline retry", async ({ page, browser }, testInfo) => {
  test.skip(!mailDir || testInfo.project.name === "mobile-chromium",
    "Requires the local Django file email backend and S3-compatible storage.");
  const email = `reader-${randomUUID()}@example.net`;
  await signIn(page, email, true);
  await page.getByRole("link", { name: "Library", exact: true }).click();
  const upload = page.waitForResponse(response => response.url().endsWith("/api/books/upload/") && response.ok());
  await page.getByLabel("Choose an EPUB or PDF").setInputFiles(sample);
  const { book, transfer } = await (await upload).json();
  await expect(page.getByText("Book saved to your library.")).toBeVisible();
  const secondWrite = await page.request.put(transfer.url, { data: await readFile(sample), headers: transfer.headers });
  expect(secondWrite.status()).toBe(412);
  const progress = `/api/books/${book.id}/progress/`;
  await expect.poll(async () => (await (await page.request.get(progress)).json()).revision).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Dismiss", exact: true }).click();
  await page.getByRole("button", { name: "Side by side" }).click();
  await page.getByLabel("Pace").selectOption("360");
  await page.getByRole("button", { name: "Reader settings" }).click();
  const settings = page.getByRole("dialog", { name: "Reader settings" });
  await settings.getByLabel("Selection type").selectOption("paragraph");
  await settings.getByRole("button", { name: "Close dialog" }).click();
  await expect.poll(async () => (await (await page.request.get("/api/preferences/")).json()).wpm).toBe(360);
  await expect.poll(async () => (await (await page.request.get("/api/preferences/")).json()).selectionMode).toBe("paragraph");
  const firstSave = page.waitForResponse(response => response.url().endsWith(progress) &&
    response.request().method() === "PUT" && response.ok());
  await page.getByRole("button", { name: "Next word", exact: true }).click();
  await firstSave;
  const word = await beat(page).getAttribute("aria-label");

  const otherContext = await browser.newContext();
  try {
    const other = await otherContext.newPage();
    await signIn(other, email, false);
    await other.getByRole("link", { name: "Library", exact: true }).click();
    await other.getByRole("link", { name: /Continue reading The Measure of Light/ }).click();
    await expect(beat(other)).toHaveAttribute("aria-label", word!);
    await expect(other.getByLabel("Pace")).toHaveValue("360");
    await other.getByRole("button", { name: "Reader settings" }).click();
    const otherSettings = other.getByRole("dialog", { name: "Reader settings" });
    await expect(otherSettings.getByLabel("Selection type")).toHaveValue("paragraph");
    await otherSettings.getByRole("button", { name: "Close dialog" }).click();
    await expect.poll(() => other.evaluate(() =>
      Array.from(CSS.highlights.get("rsvp-passage") ?? [], range => range.toString()).join("").trim()
    )).toBe("The Measure of Light");
    await expect(other.locator(".workspace")).toHaveAttribute("data-layout", "side");

    await page.context().setOffline(true);
    await expect(page.getByText(/Offline. You can keep reading/)).toBeVisible();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect(beat(page)).not.toHaveAttribute("aria-label", word!);
    await page.getByRole("button", { name: "Pause", exact: true }).click();

    const newer = other.waitForResponse(response => response.url().endsWith(progress) &&
      response.request().method() === "PUT" && response.ok());
    await other.getByRole("button", { name: "Next sentence", exact: true }).click();
    const newerPosition = await (await newer).json();
    const newerWord = await beat(other).getAttribute("aria-label");
    await page.context().setOffline(false);
    await expect(page.getByText("Another device saved a newer reading position.")).toBeVisible();
    expect(await (await other.request.get(progress)).json()).toEqual(newerPosition);
    await page.getByRole("button", { name: "Go to saved position" }).click();
    await expect(beat(page)).toHaveAttribute("aria-label", newerWord!);
  } finally {
    await page.context().setOffline(false);
    await otherContext.close();
  }

  const unrelated = await browser.newContext();
  try {
    const stranger = await unrelated.newPage();
    await signIn(stranger, `reader-${randomUUID()}@example.net`, true);
    expect(await (await stranger.request.get("/api/books/")).json()).toEqual([]);
    expect((await stranger.request.get(`/api/books/${book.id}/download/`)).status()).toBe(404);
    expect((await stranger.request.get(progress)).status()).toBe(404);
  } finally {
    await unrelated.close();
  }

  const { url: storedFile } = await (await page.request.get(`/api/books/${book.id}/download/`)).json();
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Book settings for The Measure of Light" }).click();
  await page.getByLabel("Book title").fill("Evening reading");
  await page.getByRole("button", { name: "Save title" }).click();
  await expect(page.getByRole("link", { name: "Continue reading Evening reading" })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Book settings for Evening reading" }).click();
  await page.getByRole("button", { name: "Delete book", exact: true }).click();
  await page.getByRole("dialog", { name: "Delete book?" }).getByRole("button", { name: "Delete book", exact: true }).click();
  await expect(page.getByRole("heading", { name: "No saved books" })).toBeVisible();
  expect(await (await page.request.get("/api/books/")).json()).toEqual([]);
  expect((await page.request.get(storedFile)).status()).toBe(404);
});

test("development signup, independent upload retries and cross-tab logout", async ({ page, context }) => {
  test.skip(!process.env.RSVP_E2E_USERNAME, "Requires Django with username signup.");
  const username = "reader-" + randomUUID();
  await page.goto("/account");
  await page.getByRole("button", { name: "Create an account" }).click();
  await expect(page.locator("form input")).toHaveCount(2);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText(username)).toBeVisible();

  const other = await context.newPage();
  await other.goto("/account");
  await expect(other.getByText(username)).toBeVisible();
  const attempted: string[] = [];
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/books/upload/", async route => {
    attempted.push(route.request().postDataJSON().sha256);
    await blocked;
    return route.fulfill({ status: 503, json: {} });
  });
  await page.getByRole("link", { name: "Library", exact: true }).click();
  for (const file of [sample, fileURLToPath(new URL("./fixtures/untagged-bookmark.pdf", import.meta.url))]) {
    await page.getByLabel("Choose an EPUB or PDF").setInputFiles(file);
    await expect(beat(page)).toBeVisible();
    await page.getByRole("link", { name: "Library", exact: true }).click();
  }
  expect(attempted).toHaveLength(1);
  release();
  await expect.poll(() => new Set(attempted).size).toBe(2);
  expect(attempted).toHaveLength(2);
  await other.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "No saved books" })).toBeVisible();
  await other.close();
});
