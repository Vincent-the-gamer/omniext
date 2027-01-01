<div align="center">
    <img src="public/banner.png" style="width: 1000px;"/>
    <h1>Omniext</h1>
    <p>Omnipotent browser extension.</p>
</div>

> [!WARNING]
> This repo is in active development for now.

## Abilities

Omniext keeps a few small fixes in one extension. Every feature has its own switch
and domain rules, saved in your browser, and the ones that change browser settings
apply browser-wide.

## Features

- **Unlock Copy Restrictions** — restores selecting, copying and right-clicking on sites that block them.
- **Navigation Guard** — blocks script-initiated redirects, popups and synthetic link clicks on domains you choose, while real user clicks still work.
- **Code Viewer** — pretty-prints JSON pages and highlights JavaScript, TypeScript and shell scripts opened as plain text, all in one layout.
- **Bilibili Direct Download** — adds a download entry to Bilibili video pages that lists the direct video and audio links for the page you are on.
- **Cloud Drive Direct Links** — adds a floating button on supported cloud drive pages (and a direct-link button next to each file row on Baidu Netdisk) that resolves direct download links for selected or chosen files on Baidu Netdisk, Aliyun Drive / Alipan, Tianyi Cloud, Xunlei Cloud, Quark Cloud Drive and China Mobile Cloud, ready to copy without launching any download tool.
- **WebRTC Network Limiter** — sets Chrome's WebRTC IP policy so a site cannot read your real or local IP.
- **GitHub Folder Download** - download any sub-folder of GitHub repository.
- **Tripo Model Capture** — captures the 3D models a Tripo page actually loads and saves them individually or as a ZIP.
- **Repository File Icons** — shows Material icons for files and folders in repository file lists on GitHub, GitLab, Gitee, Gitea and Forgejo, including self-hosted instances.
- **Network Inspector** - Add card into devtool, providing send request to Postman, ApiPost. 

More features coming soon.

## Config Import/Export Support

You can export your config to JSON file. When you update the extension, re-import it back.

## Development

`bun install` (or `bun run icons`) regenerates the Material icon assets from the pinned
`material-icon-theme` version: the referenced SVGs go to `public/material-icons/`, and the
name → icon lookup table goes to `features/file-icons/material-icons.generated.ts`. Both are
gitignored, and `dev` / `build` / `zip` regenerate them before every run.

## Credits

- File and folder icons come from [material-icon-theme](https://github.com/material-extensions/vscode-material-icon-theme) (MIT).
- Repository provider selectors are adapted from [material-icons-browser-extension](https://github.com/material-extensions/material-icons-browser-extension) (MIT).

## License

[MIT](./LICENSE) Copyright (c) 2026-present Vincent-the-gamer
