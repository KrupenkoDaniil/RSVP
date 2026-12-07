import { stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const web = fileURLToPath(new URL("../../../../rsvp-reader/web/", import.meta.url));
const requireWeb = createRequire(resolve(web, "package.json"));
const args = process.argv.slice(2);
const samples = args[0] === "--samples";
if (samples) args.shift();

async function check(input) {
  const file = resolve(input);
  const info = await stat(file);
  if (!info.isFile()) throw new Error("Choose a regular book file.");

  const { size } = info;
  const { createServer } = requireWeb("vite");
  const { chromium } = requireWeb("@playwright/test");
  const server = await createServer({
    root: web,
    logLevel: "silent",
    server: { host: "127.0.0.1", port: 0, open: false, watch: null },
  });
  let browser;
  try {
    await server.listen();
    const origin = "http://127.0.0.1:" + server.httpServer.address().port;
    const address = origin + "/__rsvp_book_check__";
    const download = address + "/input";
    browser = await chromium.launch();
    const page = await browser.newPage({ serviceWorkers: "block" });
    await page.route("**/*", route => {
      const url = route.request().url();
      if (url === address) return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>RSVP import check</title>" });
      if (url === download) return route.fulfill({ path: file, contentType: "application/octet-stream" });
      return new URL(url).origin === origin ? route.continue() : route.abort();
    });
    await page.goto(address);
    return await page.evaluate(async ({ name, size, download, samples }) => {
      const { openBook, fileLimit } = await import("/src/books/open.ts");
      // The real importer checks the extension and size. Skip reading bytes that exceed its limit.
      const response = size <= fileLimit ? await fetch(download) : undefined;
      if (response && !response.ok) throw new Error("Could not read the local input.");
      const input = response ? await response.blob() : { size };
      let book;
      try {
        book = await openBook(input, name);
      } catch (error) {
        return { status: "rejected", reason: error instanceof Error ? error.message : String(error) };
      }
      try {
        return {
          status: "accepted",
          format: book.format,
          locale: book.locale,
          sha256: book.sha256,
          units: book.units.length,
          playableUnits: book.units.filter(unit => unit.playable).length,
          nonPlayable: book.units.flatMap((unit, index) => unit.playable ? [] : [index]),
          contents: book.contents,
          startOfText: book.main ?? null,
          ...(samples ? {
            samples: book.units.flatMap((unit, index) => unit.playable ? [{
              unit: index,
              first: unit.text.slice(0, 180),
              last: unit.text.slice(-180),
            }] : []),
          } : {}),
        };
      } finally {
        book.dispose();
      }
    }, { name: basename(file), size, download, samples });
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
}

if (args.length !== 1 || args[0].startsWith("--")) {
  console.error("Usage: node check_import.mjs [--samples] <book.epub|book.pdf>");
  process.exitCode = 2;
} else {
  const deadline = setTimeout(() => {
    console.error("Import check timed out after 120 seconds. Retry in the local reader.");
    process.exit(2);
  }, 120_000);
  try {
    const result = await check(args[0]);
    console.log(JSON.stringify(result, null, 2));
    if (result.status === "rejected") process.exitCode = 1;
  } catch (error) {
    console.error("Import check could not run. " + error.message);
    process.exitCode = 2;
  } finally {
    clearTimeout(deadline);
  }
}
