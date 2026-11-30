# OmniTool

OmniTool is a desktop workspace for screen recording, PDF editing, website inspection, notes, clipboard history, reminders, colors, and settings.

## Run from source

Install Node.js 22.13 or later, then run:

```sh
npm ci
npm run build:app
npx electron .
```

Use `npm run dev` for live development. Run `npm test` for unit checks and `npm run test:electron` for the desktop checks.

## Package a release

| Platform | Command | Output |
| --- | --- | --- |
| Windows | `npm run package:win` | x64 setup executable |
| macOS | `npm run package:mac` | Native-architecture disk image and archive |
| Linux | `npm run package:linux` | x64 AppImage and Debian package |

Release files go in `release/<version>/`. The GitHub Actions release workflow runs packaging on each platform.

On Windows, install into a dedicated app folder such as `D:\Apps\OmniTool`. Keep the Git checkout in its own folder.

Use **Settings → Export backup** to save notes, reminders, colors, clipboard history, and preferences. Keep recordings and document exports in a separate backup.
