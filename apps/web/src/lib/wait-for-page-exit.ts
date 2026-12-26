const LEAVE_PAGE_TIMEOUT_MS = 10_000;

/**
 * Await it in an Action, after starting a redirect to another site, to keep the button pending while
 * the browser leaves. It resolves when the user comes back through the back/forward cache, or after
 * a timeout if the browser never left, because React holds other transitions until the Action ends.
 */
export function waitForPageExit() {
  return new Promise<void>((resolve) => {
    window.addEventListener("pageshow", () => resolve(), { once: true });
    setTimeout(resolve, LEAVE_PAGE_TIMEOUT_MS);
  });
}
