/** Back for the page that frames this site. An adapter page on another origin
 *  can hold the site in a frame; it asks whether the site can go back and tells
 *  it to. An open panel (a modal dialog) counts as the place to go back from:
 *  Back closes it and changes no page. Otherwise Back is the browser's own
 *  history of the frame. A page that is not framed does nothing here.
 *
 *  The messages are a contract with the adapter, which other sites share:
 *
 *  - adapter to site `{type: "back.init"}`, on every load event of the frame
 *    (Chromium can send that event again for a page that is already loaded)
 *  - site to adapter `{type: "canGoBack", canGoBack}`, at once after
 *    `back.init`, then each time the answer changes
 *  - adapter to site `{type: "goBack"}` */

/** The adapter has the site's scheme and hostname and one of these ports: its
 *  own on the server's computer, and the forward that other devices use. Other
 *  programs are served on other ports of the same hostname, so no other port is
 *  accepted. */
const ADAPTER_PORTS = [3262, 10011];

/** The open modal dialogs, the one opened last at the end. */
let panels: HTMLDialogElement[] = [];

/** Reads the open panels again. The document lists them in its own order, not
 *  the order they were opened in, so the order seen so far is kept. */
function openPanels(): HTMLDialogElement[] {
  const open = [...document.querySelectorAll<HTMLDialogElement>("dialog:modal")];
  panels = [...panels.filter((panel) => open.includes(panel)), ...open.filter((panel) => !panels.includes(panel))];
  return panels;
}

/** Answers the page around this one. Call it once, while the document loads:
 *  the adapter's first message comes with the frame's load event. */
export function answerBack(): void {
  if (window.parent === window) return;
  const accepted = ADAPTER_PORTS.map((port) => `${location.protocol}//${location.hostname}:${port}`);
  // Not every browser has the Navigation API; without it only a panel can go back.
  const navigation: Navigation | undefined = window.navigation;
  /** The origin that sent `back.init`, and the last answer it was given. */
  let adapter: string | null = null;
  let answered: boolean | null = null;

  const answer = () => {
    const canGoBack = openPanels().length > 0 || (navigation?.canGoBack ?? false);
    if (adapter === null || canGoBack === answered) return;
    answered = canGoBack;
    window.parent.postMessage({ type: "canGoBack", canGoBack }, adapter);
  };

  const goBack = () => {
    const panel = openPanels().at(-1);
    if (panel) panel.close();
    else if (navigation?.canGoBack) {
      // Both promises reject when a later navigation replaces this one.
      const { committed, finished } = navigation.back();
      committed?.catch(() => {});
      finished?.catch(() => {});
    }
  };

  addEventListener("message", (event) => {
    if (event.source !== window.parent || !accepted.includes(event.origin)) return;
    if (event.data?.type === "back.init") {
      adapter = event.origin;
      answered = null;
      answer();
    } else if (event.data?.type === "goBack") goBack();
  });
  navigation?.addEventListener("currententrychange", answer);
  // A dialog shows that it is open in its `open` attribute; one that is
  // removed while open changes only the tree.
  new MutationObserver(answer).observe(document, { subtree: true, childList: true, attributeFilter: ["open"] });
}
