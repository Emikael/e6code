/**
 * T11 (11g): the provider update pop-up stays until someone closes it, and covers what the screenshot run photographs.
 * The run closes it with its close button and with nothing else: its other button installs the update on the computer
 * that runs the check. src/renderer/src/e6-visor-toast.test.tsx holds these selectors to the app's own pop-up.
 */

/** Each update pop-up that is still in the page, one that is on its way out included. */
export const PROVIDER_TOAST = ".provider-update-toast[data-sonner-toast]";
/** The close button of each update pop-up that is not closed yet. */
export const PROVIDER_TOAST_CLOSE = `${PROVIDER_TOAST}:not([data-removed="true"]) [data-close-button]`;
