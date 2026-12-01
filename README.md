# OmniTool

OmniTool is a desktop workspace for screen recording, PDF editing, website inspection, notes, clipboard history, reminders, colors, and settings.

## PDF, color, and file tools

- Open PDFs in OmniTool from your system's **Open with** menu or press **Ctrl / ⌘ + O**. The PDF Library lists your recent documents. Click text in the reader to replace it. Saving flattens pages with text replacements. Scanned pages require OCR.
- On Windows, **Pick from screen** minimizes OmniTool. Use the desktop normally and hold the right mouse button over a pixel for about half a second. Press **Ctrl+Shift+C** to start or cancel picking from any app.
- On macOS and Linux, the screen picker uses a click. Grant screen recording access if the operating system asks for it.
- **File Studio** edits images, estimates output size at the selected quality, converts supported documents and media, and creates ZIP archives.
- Use **PDF Size tools** for lossless PDF optimization, smaller raster copies, or different page dimensions.
- **Video Studio** imports videos and recordings, trims and reorders clips on a zoomable timeline, and mixes soundtracks with video audio. Import SRT or WebVTT as editable text layers and export timed text as SRT. Preview motion, color looks, and expanded transitions in any build. Exporting edits with those effects requires OmniTool Pro. Standard edits and projects remain available in Free.
- **Ctrl / ⌘ + K** opens tool search. **Ctrl / ⌘ + Shift + Space** opens it from another app. Press **F1** to see all shortcuts.
- The [Chrome color picker](chrome-extension/) runs in the Chrome side panel and keeps its own local palette.

## Run from source

Install Node.js 22.13 or later. Windows development builds use the .NET Framework compiler to build the desktop picker. Then run:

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

Windows x64 preparation downloads the pinned FFmpeg 9.1 Essentials archive and verifies its SHA-256 digest. macOS and Linux builds use native, redistributable FFmpeg and FFprobe 9.1 or later, plus their `LICENSE`. Set `OMNITOOL_MEDIA_BIN_DIR` to the directory containing these files. On CI, configure HTTPS tar archive URLs and SHA-256 digests with the `FFMPEG_MACOS_X64_*`, `FFMPEG_MACOS_ARM64_*`, and `FFMPEG_LINUX_X64_*` repository variables. Each archive has `ffmpeg`, `ffprobe`, and `LICENSE` at its root. Run `npm run prepare:media` before running native tests independently of packaging.

## Configure OmniTool Pro

Create one flat monthly recurring Stripe Price for OmniTool Pro with the following currency options. Stripe Checkout presents the supported local currency and the final total.

| Currency | Monthly price |
| --- | ---: |
| USD | $7.99 |
| INR | ₹399 |
| EUR | €7.99 |
| GBP | £6.99 |
| CAD | C$10.99 |
| AUD | A$11.99 |

Use Stripe test mode first. Configure the Customer Portal for cancellation and payment method updates. Run `npm run billing:start` with `STRIPE_SECRET_KEY`, `STRIPE_PRO_PRICE_ID`, `BILLING_SIGNING_KEY` (at least 32 random bytes in base64url), and an HTTPS `BILLING_PUBLIC_ORIGIN`. Keep the Stripe key and signing key on the server. The service binds to loopback by default for use behind a TLS reverse proxy with rate limits. When replacing the Price, include earlier IDs in `STRIPE_LEGACY_PRO_PRICES` to honor existing subscriptions.

Build OmniTool with `VITE_OMNITOOL_BILLING_ORIGIN` set to the same public HTTPS origin. This variable is public and is bundled into the app. In Settings, use Subscribe to Pro, finish checkout in the browser, and refresh. Save the recovery key privately to restore a subscription on another device. Subscription checks require an internet connection. OmniTool verifies the subscription status at Stripe before authorizing a Pro export.

Before a public listing, verify checkout and renewal in the intended merchant account and regions, publish your privacy and subscription terms, sign the platform installers, and make the exact corresponding FFmpeg source and build information available with your distribution.

On Windows, install into a dedicated app folder such as `D:\Apps\OmniTool`. Keep the Git checkout in its own folder.

Use **Settings → Export backup** to save notes, reminders, colors, clipboard history, and preferences. Keep recordings and document exports in a separate backup.
