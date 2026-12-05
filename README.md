# OmniTool

OmniTool is a desktop workspace for screen recording, PDF editing, website inspection, notes, clipboard history, reminders, colors, and settings.

## PDF, color, and file tools

- Open PDFs in OmniTool from your system's **Open with** menu or press **Ctrl / ⌘ + O**. The PDF Library lists your recent documents. Click text in the reader to replace it. Saving flattens pages with text replacements. Scanned pages require OCR.
- On Windows, **Pick from screen** minimizes OmniTool. Use the desktop normally and hold the right mouse button over a pixel for about half a second. Press **Ctrl+Shift+C** to start or cancel picking from any app.
- On macOS and Linux, the screen picker uses a click. Grant screen recording access if the operating system asks for it.
- **File Studio** edits images, estimates output size at the selected quality, converts supported documents and media, and creates ZIP archives.
- Use **PDF Size tools** for lossless PDF optimization, smaller raster copies, or different page dimensions.
- **Video Studio** edits videos and recordings on a zoomable timeline with keyframes for position, zoom, and rotation, plus animated text and images. Import SRT or WebVTT as editable text layers and export timed text as SRT. Preview 33 transitions, mix audio, customize speed ramps, and build picture-in-picture layouts. Free exports include standard edits, keyframes, layer animation, and five transitions. Pro exports unlock speed ramps, picture-in-picture, motion presets, color looks, effects, and the remaining transitions.
  - In **Text → Automatic captions**, transcribe up to five minutes of timeline audio at a time and review the generated cues before export. In **Text** or **Image**, select a layer and use **Track motion** to follow a visible detail from the playhead for up to ten seconds. In **Cutout**, save up to 60 seconds of a source clip with a transparent or solid-color background. A saved cutout can be used as a picture-in-picture layer. These tools process media on the device.
- **Resume Builder** lets you edit a locally saved draft and preview 120 designs that combine 12 header and typography styles with 10 page structures. Choose an accent separately. Export an A4 PDF, or import selectable-text PDF, DOCX, or TXT for offline feedback or to fill a draft. Review the imported fields before exporting.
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

Video AI preparation stages the verified Whisper and PPHumanSeg models. Windows x64 uses the pinned whisper.cpp CPU release. For a manual macOS or Linux build, compile whisper.cpp 1.8.4 with `BUILD_SHARED_LIBS=OFF` and point `OMNITOOL_WHISPER_CLI` to the resulting `whisper-cli` executable. The release workflow builds it on the native runners.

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

Build OmniTool with `VITE_OMNITOOL_BILLING_ORIGIN` set to the same public HTTPS origin. This variable is public and is bundled into the app. In Settings, choose your payment method, finish checkout in the browser, and refresh. Save the recovery key privately to restore a subscription on another device. OmniTool verifies the subscription with the billing provider before authorizing a Pro export.

### PayPal for international subscriptions

PayPal checkout can run by itself or alongside Stripe. An India-registered PayPal Business account can take eligible international payments. Use a separate provider for Indian domestic subscriptions. [PayPal India payment rules](https://www.paypal.com/in/cshelp/article/can-i-use-paypal-to-receive-payments-from-indian-customers-help1049)

1. In the [PayPal Developer Dashboard](https://developer.paypal.com/dashboard/), open **Apps & Credentials**, select **Sandbox**, and create an **OmniTool Pro** REST app. Use its sandbox business merchant to create and activate an ongoing **$7.99 USD/month** plan. Configure one regular monthly cycle with no trial or setup charge.
2. Set `PAYPAL_MODE=sandbox`, `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_PLAN_ID`, and `BILLING_PAYPAL_STATE_DIR` on the test billing server, together with `BILLING_SIGNING_KEY` and `BILLING_PUBLIC_ORIGIN`. Keep credentials in the server’s secret manager. Keep the state directory on private persistent storage and back it up with the signing key. Run one billing service instance against that directory.
3. Point a test desktop build at the test HTTPS billing endpoint. Open **Settings → Subscription → Test PayPal checkout**. Use a sandbox buyer account and refresh after checkout. Verify a paid activation, a failed payment, cancellation, and recovery on a second device. The browser’s checkout return page only tells the user to refresh. The server reads PayPal’s subscription and payment state to determine access.
4. After completing sandbox verification and merchant onboarding, use a separate production billing deployment with `PAYPAL_MODE=live`, live credentials, a live plan, a separate signing key, and a separate state directory. PayPal sandbox recovery keys are rejected in live mode.

Before a public listing, verify checkout and renewal in the intended merchant account and regions, publish your privacy and subscription terms, sign the platform installers, and make the exact corresponding FFmpeg source and build information available with your distribution.

### Enable optional AI resume review

Set `OPENAI_API_KEY` and `OPENAI_RESUME_MODEL` on the billing server. Choose a model that supports Structured Outputs on the Responses API. The API key stays on the server. The desktop client sends resume text and an optional job description only after the user chooses AI review and confirms what to share. Common contact details are redacted before upload. The server checks Pro access and limits requests. Local resume editing, import, feedback, and PDF export work without this setup. [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs)

On Windows, install into a dedicated app folder such as `D:\Apps\OmniTool`. Keep the Git checkout in its own folder.

Use **Settings → Export backup** to save notes, reminders, colors, clipboard history, and preferences. Keep recordings and document exports in a separate backup.
