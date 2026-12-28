import type { FrameLocator, Page } from "@playwright/test";
import { expect, test } from "./fixture.ts";

// Back for the page that frames the site (src/back.ts), with a small parent
// page in the adapter's place. The accepted ports are fixed, and another
// program may be using them on this computer, so nothing here listens on
// them: the browser's requests for the parent's origin are answered by the
// check itself (Playwright's routing) and never reach a port.

// A page that comes from no port counts as outside the local network, from where
// the browser refuses a local frame without this permission.
test.use({ permissions: ["local-network-access"] });

/** The messages that the parent page keeps. */
type Kept = { seen: { origin: string; data: unknown }[] };

const PARENT = `<!doctype html><title>Parent</title><style>iframe{position:fixed;inset:0;width:100%;height:100%;border:0}</style><script>
seen = [];
addEventListener("message", (event) => seen.push({ origin: event.origin, data: event.data }));
</script>`;

const HOLDING = "#latest-body .holding-open";

/** Opens a parent page at `origin` that holds the site's `path` in a frame. It
 *  sends nothing until the check does, unless `init`: then it sends
 *  `back.init` on every load of the frame, as the adapter does. */
async function framed(page: Page, home: string, { origin = adapter(home), path = "/", init = true } = {}): Promise<FrameLocator> {
  await page.route(`${origin}/**`, (route) => route.fulfill({ contentType: "text/html", body: PARENT }));
  // The check's own echo in the frame, for answers().
  await page.addInitScript(() => {
    if (window !== top) addEventListener("message", (event) => event.data === "echo" && window.parent.postMessage("echo", "*"));
  });
  await page.goto(`${origin}/`);
  await page.evaluate(
    ({ src, target }) =>
      new Promise<void>((resolve) => {
        const frame = document.createElement("iframe");
        frame.addEventListener("load", () => {
          if (target) frame.contentWindow!.postMessage({ type: "back.init" }, target);
          resolve();
        });
        frame.src = src;
        document.body.append(frame);
      }),
    { src: home + path, target: init ? home : null },
  );
  return page.frameLocator("iframe").first();
}

/** The site's origin with another port, by default the adapter's own. */
const adapter = (home: string, port = 3262) => `${new URL(home).protocol}//${new URL(home).hostname}:${port}`;

const send = (page: Page, home: string, type: string) =>
  page.evaluate(({ type, home }) => frames[0]!.postMessage({ type }, home), { type, home });

/** The answers the parent received, in order. The frame is asked for an echo
 *  first: messages keep their order, so an answer that the site gave to
 *  anything sent before is in the list. */
async function answers(page: Page, home: string): Promise<unknown[]> {
  await page.evaluate((home) => {
    const echoed = new Promise<void>((resolve) => addEventListener("message", (event) => event.data === "echo" && resolve()));
    frames[0]!.postMessage("echo", home);
    return echoed;
  }, home);
  const seen = await page.evaluate(() => (window as unknown as Kept).seen);
  const site = seen.filter((message) => message.data !== "echo");
  for (const message of site) expect(message).toEqual({ origin: home, data: { type: "canGoBack", canGoBack: expect.any(Boolean) } });
  return site.map((message) => (message.data as { canGoBack: boolean }).canGoBack);
}

const said = (page: Page, home: string, expected: boolean[]) => expect.poll(() => answers(page, home)).toEqual(expected);

test("the framed site is silent before back.init, then says when the answer changes, and goBack walks back to its first page", async ({ page, home }) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  const site = await framed(page, home.url, { init: false });
  const nav = site.locator("#workspace-nav");
  const current = nav.locator('[aria-current="page"]');
  await nav.getByRole("link", { name: "Runs & saved" }).click();
  await expect(current).toContainText("Runs & saved");
  await said(page, home.url, []);
  await send(page, home.url, "back.init");
  await said(page, home.url, [true]);
  await send(page, home.url, "goBack");
  await expect(current).toContainText("Build strategy");
  await said(page, home.url, [true, false]);

  // Nothing is left to go back to.
  await send(page, home.url, "goBack");
  await said(page, home.url, [true, false]);
  await expect(current).toContainText("Build strategy");

  // A second page change with the same answer says nothing.
  await nav.getByRole("link", { name: "Runs & saved" }).click();
  await nav.getByRole("link", { name: "Result review" }).click();
  await expect(current).toContainText("Result review");
  await said(page, home.url, [true, false, true]);
  await send(page, home.url, "goBack");
  await expect(current).toContainText("Runs & saved");
  await said(page, home.url, [true, false, true]);
  expect(errors).toEqual([]);
});

test("goBack also leaves the data page, and each page of the site answers its own back.init", async ({ page, home }) => {
  const site = await framed(page, home.url);
  await said(page, home.url, [false]);
  await site.getByRole("link", { name: "Data & preparation" }).click();
  await expect(site.locator("[data-market=us]")).toBeVisible();
  await said(page, home.url, [false, true]);
  await send(page, home.url, "goBack");
  await expect(site.locator("#latest-body")).toBeVisible();
  await said(page, home.url, [false, true, false]);
});

test("the site opened on its data page answers false there", async ({ page, home }) => {
  await framed(page, home.url, { path: "/data.html" });
  await said(page, home.url, [false]);
});

test("goBack closes the open panel and changes no page", async ({ page, home }) => {
  const site = await framed(page, home.url, { path: "/#/build" });
  const address = () => page.frames()[1]!.url();
  const start = address();
  const tray = site.locator("#workspace-queue-tray");
  const holding = site.locator(".holding-dialog");
  const editor = site.locator("#variable-dialog");
  const expected = [false];
  const backCloses = async (panel: typeof tray) => {
    await expect(panel).toBeVisible();
    await said(page, home.url, [...expected, true]);
    await send(page, home.url, "goBack");
    await expect(panel).toBeHidden();
    expected.push(true, false);
    await said(page, home.url, expected);
    expect(address()).toBe(start);
  };

  await site.locator("#workspace-queue-open").click();
  await backCloses(tray);
  await site.locator(HOLDING).first().click();
  await backCloses(holding);

  await site.locator("#add-filter").click();
  await site.locator("#filter-search-new").click();
  await site.locator("#filter-options-new").getByRole("option", { name: /Create a new variable/ }).click();
  await site.locator("#variable-formula").fill("Total debt / Market cap");
  await backCloses(editor);

  // Closed by its own button, the panel no longer counts either.
  await site.locator("#workspace-queue-open").click();
  await said(page, home.url, [...expected, true]);
  await site.locator("#workspace-queue-close").click();
  await said(page, home.url, [...expected, true, false]);
  // Nor does one that leaves the page while it is open. (Last here: the page
  // does not know that its panel is gone.)
  await site.locator(HOLDING).first().click();
  await said(page, home.url, [...expected, true, false, true]);
  await holding.evaluate((panel) => panel.remove());
  await said(page, home.url, [...expected, true, false, true, false]);
});

test("goBack closes only the topmost of two panels, and a page to go back to comes after both", async ({ page, home }) => {
  const site = await framed(page, home.url, { path: "/#/runs" });
  await site.getByRole("link", { name: "Build strategy" }).click();
  await said(page, home.url, [false, true]);
  const tray = site.locator("#workspace-queue-tray");
  const holding = site.locator(".holding-dialog");
  await site.locator(HOLDING).first().click();
  await expect(holding).toBeVisible();
  // The tray comes first in the document and is opened last. The open panel
  // covers its button, so the check presses it from inside the page.
  await site.locator("#workspace-queue-open").evaluate((button: HTMLElement) => button.click());
  await expect(tray).toBeVisible();

  await send(page, home.url, "goBack");
  await expect(tray).toBeHidden();
  await expect(holding).toBeVisible();
  await send(page, home.url, "goBack");
  await expect(holding).toBeHidden();
  const current = site.locator('#workspace-nav [aria-current="page"]');
  await expect(current).toContainText("Build strategy");
  await said(page, home.url, [false, true]);
  await send(page, home.url, "goBack");
  await expect(current).toContainText("Runs & saved");
  // Chromium sends the frame's load event again after this step back, so the
  // parent asks again and may already have the same answer twice.
  await expect.poll(async () => (await answers(page, home.url)).at(-1)).toBe(false);
});

test("only the parent page on the site's hostname and one of the adapter's two ports is answered", async ({ page, home }) => {
  const site = home.url;
  /** Opens the tray in the frame, sends both messages, and returns the
   *  answers and whether the tray is still open. */
  const ask = async (origin: string) => {
    const frame = await framed(page, site, { origin });
    await frame.locator("#workspace-queue-open").click();
    await send(page, site, "back.init");
    await send(page, site, "goBack");
    const given = await answers(page, site);
    return { answered: given.length > 0, open: await frame.locator("#workspace-queue-tray").isVisible() };
  };
  for (const origin of [adapter(site), adapter(site, 10011)]) expect(await ask(origin), origin).toEqual({ answered: true, open: false });
  const elsewhere = adapter(site).replace("127.0.0.1", "localhost");
  expect(elsewhere).not.toBe(adapter(site));
  for (const origin of [adapter(site, 3263), elsewhere]) expect(await ask(origin), origin).toEqual({ answered: false, open: true });
});

test("a page of the adapter's origin that is not the site's parent is ignored", async ({ page, home }) => {
  const site = await framed(page, home.url, { init: false });
  await site.locator("#workspace-queue-open").click();
  // A second frame of the parent page, of the same origin as the parent.
  await page.evaluate(async (target) => {
    const other = document.createElement("iframe");
    document.body.append(other);
    const script = other.contentDocument!.createElement("script");
    script.textContent = `for (const type of ["back.init", "goBack"]) parent.frames[0].postMessage({ type }, ${JSON.stringify(target)})`;
    other.contentDocument!.body.append(script);
  }, home.url);
  await said(page, home.url, []);
  await expect(site.locator("#workspace-queue-tray")).toBeVisible();
  await send(page, home.url, "back.init");
  await said(page, home.url, [true]);
});

test("without the browser's Navigation API only an open panel can go back", async ({ page, home }) => {
  await page.addInitScript(() => Object.defineProperty(window, "navigation", { value: undefined }));
  const site = await framed(page, home.url);
  await site.getByRole("link", { name: "Runs & saved" }).click();
  const current = site.locator('#workspace-nav [aria-current="page"]');
  await expect(current).toContainText("Runs & saved");
  await said(page, home.url, [false]);
  await site.locator("#workspace-queue-open").click();
  await said(page, home.url, [false, true]);
  await send(page, home.url, "goBack");
  await expect(site.locator("#workspace-queue-tray")).toBeHidden();
  await said(page, home.url, [false, true, false]);
  await send(page, home.url, "goBack");
  await said(page, home.url, [false, true, false]);
  await expect(current).toContainText("Runs & saved");
});
