# AllOfThe.Tools: product and architecture spec

Updated 2026-12-30. Four converters (image, audio, video, SVG) and import from a link are built, tested in Chrome and live at https://allofthe.tools.

## What it is

A site of file tools at allofthe.tools, for people who today go to a different single-purpose site for each job: one to turn a PNG into a JPG, another to pull the sound out of a video, another to get a file from a link. Each tool here does one job on one page, in the visitor's browser.

## Principles

1. **Files are converted on the visitor's device.** Nothing a visitor chooses from their device is sent anywhere. The Content-Security-Policy enforces this (`connect-src 'self'`), so it holds even if a dependency misbehaves. The one exception is by design and visible to the visitor: importing from a link sends the link, never a file, through a server.
2. **One list drives everything.** Image formats live in `src/lib/formats.ts`, sound and video formats in `src/lib/media-formats.ts`, and the tools in `src/config/site.ts`. Pages, options, links and copy are derived from them.
3. **Every page is static.** Server code exists only where a browser cannot do the job. Today that is one endpoint, `/api/import`.
4. **Say what is lost.** Each conversion states what it costs: transparency, detail, animation, metadata.
5. **Nothing counts as working until a test converts a real file in a real browser** under the production response headers.

## Decisions made

| Date | Decision |
| --- | --- |
| 2026-12-29 | Getting files from the web is limited to **direct file links and sources whose terms allow downloading**. No ripping from streaming platforms such as YouTube or TikTok. |
| 2026-12-29 | Astro, static output, hosted on Cloudflare Workers as static assets. Workers instead of Pages because Cloudflare directs new projects there and the import endpoint needs Workers features. |
| 2026-12-29 | No UI framework. The converter is one TypeScript module over plain markup. |
| 2026-12-29 | Strict Content-Security-Policy and cross-origin isolation from the first day. Both are revisited under "Open decisions". |
| 2026-12-29 | The look is monochrome, clean and modern: Inter for all text, white with black text by default, and a switch that makes it black with white text. The logo is a wrench whose ring end is an asterisk, the sign for "all of them". |
| 2026-12-30 | MP4, MOV and M4A are always written as H.264 video and AAC sound, because people convert to those formats to play a file somewhere that expects exactly that. Other codecs are re-encoded, never copied in. |
| 2026-12-30 | An SVG is drawn at the size the conversion asks for, not at its own size and then enlarged. |
| 2026-12-30 | Sound that is already in a codec the new file can hold is copied, not encoded again, unless a bitrate is chosen. Anything else is written at 192 kbit/s for MP3, 160 for M4A and 128 for Ogg. |

## What is built

| Tool | Reads | Writes |
| --- | --- | --- |
| `/image-converter` | PNG, JPG, WebP, AVIF, GIF and BMP (first frame), SVG | PNG, JPG, WebP, AVIF, ICO |
| `/audio-converter` | Any audio or video file the browser can decode: MP3, WAV, FLAC, M4A, Ogg, MP4, WebM, MOV, MKV | MP3, WAV, M4A, Ogg |
| `/video-converter` | MP4, WebM, MOV, MKV | MP4, WebM, MOV, MKV |
| `/svg-converter` | The image formats above | SVG (traced), and the image formats above from an SVG |

There is also the home page, a page for each of the 70 conversions (26 for images such as `/png-to-jpg`, 32 for audio such as `/mp4-to-mp3`, 12 for video such as `/webm-to-mp4`), `/licenses`, a not-found page, a sitemap and `robots.txt`. Each conversion page shows its tool set to its format and says what the conversion costs.

**Every tool:**

- Files are added with the picker, by dropping them anywhere on the page, by pasting, or by importing a link. Several at once.
- Each file's real format is read from its first bytes and shown, so a PNG named `.jpg` is treated as a PNG.
- Each file shows its size, then its converted size and the change, or the reason it failed.
- One Download button per file, and "Download all" as a ZIP once two or more are done. Files that would share a name in the ZIP are numbered.
- Changing an option sends converted files back to waiting, so the list never shows results made with other settings.
- Failed files stay in the list and are retried by the next Convert.

**Images:** a quality from 1 to 100 for JPG, WebP and AVIF; an optional maximum width; ICO holds seven sizes from 16 to 256 pixels, padded to a square.

**SVG:** tracing uses VTracer with controls for colour precision and detail, on the image scaled to at most 1,600 pixels. Going the other way, an SVG is drawn at the width that is set (up to 8,192 pixels), at its own size when none is set, and at 256 pixels for an ICO. An SVG is only ever opened as an image, where it can run no script and load nothing.

**Audio and video:** Mediabunny, which uses the browser's own codecs (WebCodecs). MP3 is written by a WebAssembly build of LAME. AAC is written by the browser where it can and by a WebAssembly encoder where it cannot (Chrome on Linux, for one). Tracks already in the right codec are copied, not re-encoded, even when that moves them by a few hundredths of a second. MP3, M4A and Ogg have a bitrate setting; choosing one always encodes again.

**The look:**

- No colour. State that would usually be coloured is shown by inverting (hovering, dragging files over the page), by weight, and by a small square beside each file: outlined when ready, dashed while waiting, filling while converting, solid when done, struck through when failed.
- The switch in the header turns the site black with white text. The choice is remembered on the device and applied before the page is drawn. A new visitor always gets white, even on a device set to dark.
- The mark, the favicon, the touch icon and the standalone logo files are all built from one drawing by `npm run icons`.

## How it works

```
page (src/scripts/converter.ts, src/scripts/intake.ts)
  ├─ sniff the real format (src/lib/detect.ts, src/lib/sniff.ts)
  ├─ draw an SVG to pixels on the page, at the size asked for
  └─ ConverterPool (src/lib/convert/pool.ts)       1 to 4 workers for images, 1 for audio and video
       └─ worker (src/lib/convert/worker.ts)       one file at a time
            ├─ convertImage (engine.ts)            browser decoder; PNG and JPG by the browser,
            │                                      WebP and AVIF by WebAssembly, ICO (icon.ts), tracing (trace.ts)
            └─ transcode (media.ts)                Mediabunny
```

- Codecs are downloaded the first time they are needed. Converting to PNG or JPG downloads none. The AVIF encoder is 3.5 MB and the AAC fallback 2 MB.
- On cross-origin isolated pages the AVIF encoder uses several threads. Without isolation it still works, on one thread.
- A worker whose encoder failed, or that crashed, is replaced.

## Import from a link

Paste a link to a file and it is added to the list as if it had been dropped.

- The page sends the link to `POST /api/import` on the same site. Direct requests from the page to other sites stay blocked by the Content-Security-Policy, which keeps principle 1 enforceable.
- The Worker (`src/import-worker.ts`) validates the link, fetches it and streams the file back. It stores nothing and logs no links. Every other request is served as a static file without running the Worker.
- **What it fetches:** an `https` address that answers with a file one of the tools can read. The type is decided by sniffing the bytes, never by the address or the `Content-Type` header. A web page is refused. There are no site-specific extractors: the importer never parses a page, calls a platform's API or works out where a player gets its media.
- **Safeguards:** `https` only, default port only, no credentials in the address, at most 2,048 characters. Hosts that are IP addresses, `localhost` or internal names are refused, as are the media hosts of streaming platforms whose terms forbid downloading. Redirects are followed by hand, at most three, each checked by the same rules. No cookies and no forwarded headers. A 30-second limit and a 50 MB limit enforced while streaming. Requests must come from the site itself. Ten imports a minute per visitor.
- **Later:** sources whose terms allow downloading can get small adapters (a Wikimedia Commons file page, an Internet Archive item, a podcast feed's enclosure). Each is added only after reading its terms, and listed with a link to them.

## Known limits

- **Only Chrome has been tested** (automated, headless). Firefox and Safari must be checked by hand. Audio and video need WebCodecs, and which codecs a browser can read and write varies.
- Audio and video are converted in memory, so a file's size is limited by the device. There is no progress display, and a conversion that has started cannot be interrupted.
- Video has no quality setting. M4A stops at 192 kbit/s, the most the AAC encoders built into browsers accept.
- Converted images carry no metadata. The camera, date and location recorded in a photo are dropped, and so is its colour profile: wide-gamut images come out as sRGB.
- Only the first frame of an animated GIF, WebP or AVIF is converted.
- The largest image is whatever the browser's canvas allows, which is smaller on phones.
- HEIC and TIFF are read only where the browser can (Safari). Elsewhere the message names them.
- An imported file is named after the link it came from, not after the name the server gives it.

## Next

In rough order of value:

1. The manual Firefox and Safari pass, then state which browsers are supported.
2. Progress while converting audio and video, and a way to stop.
3. A quality setting for video.
4. The legal pages under "Open decisions".
5. HEIC and TIFF input everywhere; a "compress" tool; an option to keep metadata.
6. Adapters for sources whose terms allow downloading.

## Hosting

- Cloudflare Workers with static assets (`wrangler.jsonc`). Workers Builds deploys `main`.
- `public/_headers` sets the security headers, the Content-Security-Policy, cross-origin isolation, and a one-year cache for fingerprinted build files. The browser tests serve the build with the same rules.
- Pages are built as `png-to-jpg.html`, so `/png-to-jpg` is served directly with no redirect.
- `npm run build` then `npx wrangler dev` runs the site with the import endpoint locally.

## Quality gates

`npm test` runs the unit tests: image and media formats, conversion pages, sniffing, file names, the pool with stand-in workers, and the import rules. `npm run qa` type-checks the site and the tests, builds, checks that every internal link resolves, and runs the browser tests, which convert real images, sound and video in Chrome and check the results. CI runs both on every push and pull request.

The import endpoint has unit tests for its rules but no automated test against a running Worker.

## Open decisions

These are the owner's to make.

1. **How the site earns money.** The Content-Security-Policy blocks every third-party script, and cross-origin isolation blocks anything that has not opted in to being embedded. Ad and analytics scripts fail both. The choices are: no third-party scripts (donations, a paid tier, or first-party analytics only); loosen the policy on pages without a converter and keep it on pages with one; or drop isolation site-wide and accept a slower AVIF encoder. Settle it before adding any script. Cloudflare's own Web Analytics script is the first case: Cloudflare adds it to every page by default, the policy blocks it, and so it records nothing. Turn it off in Cloudflare or allow it in `public/_headers`.
2. **Legal pages.** A privacy policy and terms of use, including acceptable use for imports. Whether importing calls for a registered copyright agent and a takedown procedure is a question for a lawyer.
3. **Licence notices.** `/licenses` lists what the site redistributes, with each licence's text taken from the package itself: the image codecs (jSquash, Apache-2.0, wrapping libwebp, libavif and libaom); Mediabunny and its MP3 and AAC encoders (MPL-2.0, wrapping LAME and FFmpeg's libavcodec, both LGPL); VTracer (MIT); client-zip (MIT); and the Inter typeface (OFL-1.1). Whether that page meets every condition of the LGPL for the two encoders is a question for a lawyer.
4. **Import limits.** The size cap, and whether plain `http` links are ever accepted.
5. **The domain's settings.** Whether plain `http` and `www` redirect to `https://allofthe.tools` is set in Cloudflare, not in this repository.
