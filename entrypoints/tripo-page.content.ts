import { defineContentScript } from '#imports';
import { installPageBridge } from '@/features/tripo-model-capture/page-bridge';

/**
 * Tripo model capture's MAIN-world content script.
 *
 * The `fetch` / XHR hooks must run in the page's own JavaScript world — an
 * isolated content script patching `window.fetch` would never see the page's
 * requests. The bridge stays inert until the isolated runtime sends `start`,
 * so nothing is captured while the feature is off.
 */
export default defineContentScript({
  matches: ['*://studio.tripo3d.com/*', '*://tripo3d.ai/*', '*://*.tripo3d.ai/*'],
  runAt: 'document_start',
  world: 'MAIN',
  main() {
    installPageBridge();
  },
});
