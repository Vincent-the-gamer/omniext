# AGENTS.md

## Scope

Work confined to this repository. Reads, writes, and commands all stay inside the project root; anything above it is off-limits, and reaching outside it is something to ask about first.

Scratch lives in `.tmp/` at the project root — one directory, already gitignored. Every temporary artifact (drafts, generated output, debug logs, probe scripts) goes there, so the worktree ends up exactly as the user left it. Files that are part of the change itself go to their real home in the tree, not to `.tmp/`.

## Git

`main` is the protected trunk: every change reaches it through a pull request, never through a direct commit or push. Creating a branch, committing on it, pushing it, and opening the PR is the whole of your git write access — the merge belongs to the reviewer.

**Look before you write.** `git --no-pager log`, `diff`, `status`, `show`, and `branch -a` are free. Before anything that changes history, run `git --no-optional-locks status --short --branch` and `git branch --show-current`, and know which branch you are on and what is already staged.

**Never write to the trunk.** No `git commit` while on `main`/`master`, no `git push origin main`, no `--force` against a protected branch, no local `git merge` into it, no pushing tags from it, no deleting it. This holds for a one-line fix, a revert, or "just this once" — if the only way forward is a direct trunk commit, stop and say so. Treat `release/*`, `hotfix/*`, and any branch CI deploys from as protected too.

**Start from a branch.** If the work would land on a protected branch, switch first: fetch, then `git switch -c agent/<slug>` off an up-to-date `origin/main`. Name it after the change, not just the ticket — `agent/fix-login-timeout`, `agent/feat-pr-only-policy`. One logical change per branch; unrelated cleanup gets its own. Don't branch off another agent's unmerged work unless asked.

**Commit deliberately.** Stage explicit paths — `git add src/a.ts docs/b.md` — never `git add -A`, `git add .`, or `git commit -a`, which sweep in the user's in-progress edits, untracked files, and anything else lying around. Commit after validation, not before. Message in conventional form, `type(scope): imperative summary`, with a body that explains why the change is needed and which commands you ran (`npm test`, `cargo test`, `tsc --noEmit`) with their outcome. Never commit `.env`, credentials, tokens, keys, large binaries, or generated output; never pass `--no-verify` or otherwise skip hooks — fix what the hook reports, or report it. `.tmp/` stays out of every commit; if it turns out not to be ignored, that is a config change to ask about, not something to commit.

**Published history is append-only.** Once a branch is pushed, don't `amend`, `rebase`, `reset`, or `filter-branch` it; add follow-up commits instead. If a rewrite is genuinely required, ask first and use `--force-with-lease`, never bare `--force`.

**Push, then open the PR.** `git push -u origin <branch>`, then open it against `main` — `gh pr create --base main --head <branch> --title ... --body ...`, or hand over the compare URL when `gh` is missing or unauthenticated. Draft for incomplete work, ready for review otherwise. The body covers what changed and why, the files and areas touched, validation commands with their results, risk and rollback, and any follow-up left open. Reference the issue when one exists, and keep the PR short enough to review in one sitting — split it rather than bundling.

**You don't merge.** Never self-approve, never enable auto-merge, never run `gh pr merge` on your own PR, and never mark a draft ready on a reviewer's behalf. Keep the branch up to date when asked; after that the reviewer decides.

**Sync carefully.** `git fetch origin` to see remote state — not `git pull` into a branch with local commits. Rebase onto `origin/main` only when asked, or when the branch is clearly stale and the operation is clean. A conflict you did not create is reported, not negotiated.

**Destructive commands are hand-offs.** `reset --hard`, `clean -fd`, `stash`, `restore`, branch deletion, remote or config edits, and hook changes can erase work that isn't yours. Ask before any of them, even when they look harmless.

**When the push is blocked.** No credentials, no network, no write permission (fork-only repo): commit locally on the branch, prepare the PR title and body, and put the exact `git push` and PR-creation commands in your final message. Say plainly which step you could not complete.

**Final message.** Name the branch and its commits, give the PR URL or the prepared description, list what validation ran, and point the reviewer at what matters. If the PR is open, say what it is waiting on.

## Project Map

Omniext is a browser extension built with WXT, Vue 3, TypeScript and Bun. `wxt.config.ts` holds the manifest (permissions `storage`, `privacy`, `scripting`; host permission `<all_urls>`; web-accessible `icon/32.png`, `material-icons/*.svg`, `bilibili-page.js`). `#imports` is WXT's generated import alias; `tsconfig.json` extends `.wxt/tsconfig.json`.

### Runtime architecture

- `entrypoints/background.ts` — service worker. Applies each feature's `applySettings` / `applyBackground` on startup and storage changes; answers `omniext:browser-state` requests using `readBrowserState` and injects the navigation guard into live tabs on request.
- `entrypoints/features.content.ts` — the single all-sites, all-frames, `document_start` content script. Imports `assets/{viewer,bilibili,tripo,panlink}.css` and calls `startFeatureHost()`.
- `features/host.ts` — content-script host. Creates a runtime for every registered feature with `createRuntime`, activates it at `document_start` before settings load, watches each feature's settings for live toggles, and answers `omniext:page-info` from the top frame.
- `features/types.ts` — `FeatureDefinition`, `FeatureRuntime`, `FeatureOption`, `BrowserState` contracts.
- `features/registry.ts` — ordered feature list; drives popup order and the host/background loops.
- `entrypoints/tripo-page.content.ts` — Tripo MAIN-world content script; installs the page bridge.
- `entrypoints/panlink-page.content.ts` — MAIN-world content script on the supported cloud drive hosts; installs the panlink page bridge.
- `entrypoints/bilibili-page.ts` — unlisted script injected into Bilibili pages in the MAIN world; installs the page bridge.
- `entrypoints/navigation-guard.ts` — unlisted MAIN-world guard script, dynamically registered by the background from the `navigation-guard` domain rules and injected into already-open tabs on toggle.

### Features (`features/`)

Each page feature exports a `FeatureDefinition` from `index.ts`, is registered in `features/registry.ts`, and implements `createRuntime(context)`. All features default to `defaultEnabled: false`.

- `unlock-copy/` — `runtime.ts` intercepts copy/cut/contextmenu/drag/select events in capture phase before page scripts and overrides `user-select`.
- `navigation-guard/` — blocks script-initiated redirects, popups and synthetic clicks on configured domains. `entrypoints/navigation-guard.ts` is the MAIN-world guard (`document_start`), `guard.ts` patches `window.open`, Navigation API, synthetic link/submit clicks and scripted form submits, `runtime.ts` toggles the guard live and asks the background to inject it into open tabs, and `background.ts` + `registration.ts` maintain the dynamic content script registration from the feature's domain rules.
- `code-viewer/` — `runtime.ts` detects plain-text source documents via `utils/text-document.ts`; `json.ts` formats JSON preserving numeric literals; `highlight.ts` highlights JS/shell; `view.ts` renders the viewer.
- `bilibili-download/` — Bilibili video-page direct-link download. `runtime.ts` + `view.ts` handle the overlay entry/panel; `protocol.ts` defines the `window.postMessage` contract; `page-bridge.ts` runs in the page world (reads `window.__playinfo__`, `playinfo.ts`, fetches CDN with page credentials); `mux.ts` merges DASH video/audio into MP4 in-browser.
- `github-folder-download/` — `runtime.ts` adds a fixed bottom-right button on GitHub `/tree/…` folder views; loads `download-directory.github.io` in a hidden iframe to produce the ZIP.
- `panlink/` — cloud drive direct links. `runtime.ts` renders the floating entry/panel and per-row direct-link buttons; `view.ts` is the panel; `protocol.ts` defines the `window.postMessage` contract; `hosts.ts` maps hosts/pages to providers; `md5.ts` signs Tianyi/Mobile requests; `page/bridge.ts` runs in the page world; `page/providers/` has one resolver per drive (Baidu, Aliyun Alipan, Tianyi, Xunlei, Quark, China Mobile) plus `shared.ts` request/DOM helpers. Baidu reads new-UI rows (`tr.nd-table__body-row`), resolves per-row targets by `data-id` (fs_id), and signs `/api/download` with `sign1/sign2/sign3/timestamp` from `/api/gettemplatevariable`.
- `tripo-model-capture/` — Tripo 3D model capture. `runtime.ts` + `view.ts` render a floating capsule/panel; `protocol.ts` defines the `window.postMessage` contract; `page-bridge.ts` patches page `fetch`/XHR to capture already-requested model/resource responses.
- `file-icons/` — repository file-list icons on GitHub, GitLab, Gitee, Gitea and Forgejo. `runtime.ts` finds rows and swaps icons; `providers/` holds one adapter per site plus `registry.ts`/`shared.ts`; `lookup.ts` + `icon-data.ts` resolve icon files from the generated map; `definition.ts`/`settings.ts` hold the feature ID and folder-style option.
- `webrtc-guard/` — global feature (`global: true`, no page runtime). `policy.ts` applies/reads `chrome.privacy.network.webRTCIPHandlingPolicy`; background owns applying it.

### UI and entrypoints

- `entrypoints/popup/` — quick per-feature toggles for the active tab, domain scope/rule toggle; gets page info from the content script via `PAGE_INFO_MESSAGE`.
- `entrypoints/options/` — full settings per feature (`FeatureCard`), search, config backup import/export (`utils/config-backup.ts`), language switch.
- `entrypoints/devtools/` + `entrypoints/devtools-panel/` — Network Inspector devtools panel. `devtools/index.ts` registers the panel; `devtools-panel/App.vue` reads captured requests via `chrome.devtools.network` (`getHAR`, `onRequestFinished`); `exporters.ts` converts to Postman Collection v2.1 / ApiPost JSON; `TargetSelect.vue` and `CodeFrame.vue` are panel components. This is not part of the feature registry or `featureSettings`.
- `components/` — shared Vue components: `FeatureCard`, `RuleEditor`, `ToggleSwitch`, `SearchField`, `LanguageSwitch`, `CursorGlow`.
- `composables/` — `use-features.ts` (read/update/watch all feature settings) and `use-locale.ts` (`initLocale`, `useLocale`; persists to `local:locale`).
- `assets/` — `theme.css` (extension UI), `viewer.css`, `bilibili.css`, `tripo.css`, `panlink.css` (in-page overlays with `oe-*` classes).

### Shared utilities (`utils/`)

- `feature-settings.ts` — per-feature storage `local:feature:<id>`, `normalizeSettings`, scope/rule evaluation, `isFeatureActive`, `settingsForHost`.
- `host.ts` — domain-rule parsing/matching (`example.com`, `*.example.com`, IP wildcards, `*`).
- `i18n.ts` — English/Chinese dictionary, `translate`, `localized`, locale storage `local:locale`.
- `messaging.ts` — message constants/types for `omniext:page-info` and `omniext:browser-state`.
- `browser-state.ts` — `readFeatureBrowserState` (asks background first, falls back to local read).
- `config-backup.ts` — export/import config JSON (`format: omniext/config`, version 1).
- `feature-search.ts` — shared multi-term feature search.
- `text-document.ts` — plain-text/source document detection and content sniffing for the code viewer.
- `viewer-bar.ts`, `dom.ts` — shared DOM helpers for in-page viewers.
- `app.ts` — author/repo/version constants (version from manifest).

### Build, scripts, and generated files

- `scripts/build-material-icons.mjs` — generates `public/material-icons/*.svg` and `features/file-icons/material-icons.generated.ts` from `material-icon-theme`; both outputs are gitignored.
- `public/` — static icons/logos (`apipost.svg`, `postman.svg`, `banner.png`, `icon/`) plus generated `material-icons/`.
- Package scripts (`bun run <name>`): `dev`, `dev:firefox`, `build`, `build:firefox`, `zip`, `zip:firefox`, `icons`, `knip`, `dep`. `postinstall` runs `wxt prepare` and the icon script. No test/lint/typecheck scripts are defined; `knip` is the only code check.

### Conventions when changing code

- Add a page feature by creating `features/<id>/index.ts` with a `FeatureDefinition` and appending it to `features/registry.ts`; the host, popup and options pages pick it up automatically. Make `activate`/`deactivate` idempotent.
- Global features set `global: true`, omit `createRuntime`, and implement `applySettings` / `readBrowserState`; background applies settings and UI verifies real browser state.
- Add UI strings to the en/zh dictionary in `utils/i18n.ts`; feature metadata uses `LocalizedText`. Code comments are mixed Chinese/English.
- For page-world data or credentialed requests, use a MAIN-world bridge with a `source`-guarded `window.postMessage` protocol (see `bilibili-download`, `tripo-model-capture`, `panlink`). Avoid mutating site containers that depend on SSR/hydration; prefer isolated overlays and prefix injected classes/ids with `oe-` or `omniext-`.
- Settings must go through `normalizeSettings` before storage; keep `defaultEnabled` false for new features.