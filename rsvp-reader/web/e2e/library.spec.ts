import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const mailDir = process.env.RSVP_E2E_MAIL_DIR;
const sample = fileURLToPath(new URL("../public/books/the-measure-of-light.epub", import.meta.url));
const beat = (page: Page) => page.getByTestId("current-word");

async function signIn(page: Page, email: string, create: boolean) {
  await page.goto("/");
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Sign in or create an account" }).click();
  if (create) await page.getByRole("button", { name: "Create account", exact: true }).click();
  const previous = new Set(await readdir(mailDir!).catch(() => [] as string[]));
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send code", exact: true }).click();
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
  await expect(page.getByText(email, { exact: true })).toBeVisible();
}

test("private upload, second-device restore and stale offline retry", async ({ page, browser }, testInfo) => {
  test.skip(!mailDir || testInfo.project.name === "mobile-chromium",
    "Requires the local Django file email backend and S3-compatible storage.");
  const email = `reader-${randomUUID()}@example.net`;
  await signIn(page, email, true);
  await page.getByRole("button", { name: "Close dialog" }).click();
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
    await other.getByRole("button", { name: /The Measure of Light/ }).click();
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
});
