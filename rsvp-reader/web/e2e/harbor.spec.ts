import { test, expect } from "@playwright/test";

test("Harbor resumes on the second Wait here without an EPUB", async ({ page }) => {
  const root = "../../Documentation/examples/harbor/";
  await page.route("**/fixture/book.rsvp", route => route.fulfill({ path: root + "after/book.rsvp" }));
  await page.route("**/fixture/resolved.json", route => route.fulfill({ path: root + "resolved.json" }));
  await page.route("**/src/main.tsx", route => route.fulfill({ contentType: "text/javascript", body: 'import "/e2e/harbor.tsx";' }));
  await page.goto("/");
  await expect(page.getByTestId("current-word")).toHaveText("here.");
  await expect(page.locator(".book-text strong")).toHaveText("train");
  expect(await page.evaluate(() => {
    const ranges = Array.from(CSS.highlights.get("rsvp-saved")!);
    const active = Array.from(CSS.highlights.get("rsvp-passage")!);
    const notes = Array.from(CSS.highlights.get("rsvp-note")!);
    const second = Array.from(document.querySelectorAll(".book-text p span")).filter(el => el.textContent === "Wait here.")[1];
    return active[0].startContainer.parentElement === second && ranges[0].startContainer.parentElement === second &&
      notes.map(r => r.toString()).join("") === "train arrived.At the";
  })).toBe(true);
  await page.getByRole("button", { name: "Highlights and notes" }).click();
  await expect(page.getByText("Notice the change of scene.")).toBeVisible();
});
