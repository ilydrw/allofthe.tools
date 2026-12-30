# AllOfThe.Tools: product and architecture spec

Implementation update, 2026-12-30. All four services share a file picker, detection, conversion queue and ZIP downloads. Image export includes seven-size ICO, resizing and same-format compression. SVG input renders in image mode. Audio and video use Mediabunny with a local MP3 encoder and browser codecs. SVG tracing uses VTracer with detail and color precision controls. The sections below preserve the original design and milestone 1 limitations for reference. Import accepts direct HTTPS files up to 50 MB, with 10 requests per minute per visitor per Cloudflare location. Both domains are managed through the dashboard.

## What it is

A site of file tools at allofthe.tools, for people who today go to a different single-purpose site for each job: one to turn a PNG into a JPG, another to shrink a photo, another to get a file from a link. Each tool here does one job on one page, in the visitor's browser.

## Principles

1. **Files are converted on the visitor's device.** Nothing a visitor chooses from their device is sent anywhere. The Content-Security-Policy enforces this (`connect-src 'self'`), so it holds even if a dependency misbehaves. The one exception is by design and visible to the visitor: importing from a link (milestone 2) sends the link, never a file, through a server.
2. **One list drives everything.** Formats live in `src/lib/formats.ts`. Pages, options, links and copy are derived from it, so adding a format is one entry plus an encoder.
3. **Every page is static.** Server code exists only where a browser cannot do the job.
4. **Say what is lost.** Each conversion page states what the conversion costs: transparency, detail, animation.
5. **Nothing counts as working until a test converts a real file in a real browser** under the production response headers.

## Decisions made

| Date | Decision |
| --- | --- |
| 2026-12-29 | Getting files from the web is limited to **direct file links and sources whose terms allow downloading**. No ripping from streaming platforms such as YouTube or TikTok. See milestone 2. |
| 2026-12-29 | Astro, static output, hosted on Cloudflare Workers as static assets. Workers instead of Pages because Cloudflare directs new projects there and the import endpoint needs Workers features. |
| 2026-12-29 | No UI framework. The converter is one TypeScript module over plain markup. |
| 2026-12-29 | Strict Content-Security-Policy and cross-origin isolation from the first day. Both are revisited under "Open decisions". |
| 2026-12-29 | The look is monochrome, clean and modern: Inter for all text, white with black text by default, and a switch that makes it black with white text. The logo is a wrench whose ring end is an asterisk, the sign for "all of them". |

## Milestone 1: image converter (built)

**Reads** PNG, JPG, WebP, AVIF, GIF (first frame) and BMP. **Writes** PNG, JPG, WebP and AVIF.

**Pages:** the home page, `/image-converter`, one page for each of the 20 conversions (`/png-to-jpg`, `/webp-to-png`, …), a not-found page, a sitemap and `robots.txt`.

**The converter:**

- Files are added with the picker or by dropping them anywhere on the page. Several at once.
- The output format and, for JPG, WebP and AVIF, a quality from 1 to 100. Each format has its own starting quality.
- Each file shows its size, then its converted size and the change, or the reason it failed.
- One Download button per file, and "Download all" as a ZIP once two or more are done. Files that would share a name in the ZIP are numbered.
- Changing an option sends converted files back to waiting, so the list never shows results made with other settings.
- Failed files stay in the list and are retried by the next Convert.

**The look:**

- No colour. State that would usually be coloured is shown by inverting (hovering, dragging files over the page), by weight, and by a small square beside each file: outlined when ready, dashed while waiting, filling while converting, solid when done, struck through when failed.
- The switch in the header turns the site black with white text. The choice is remembered on the device and applied before the page is drawn, so there is no white flash on later visits.
- A new visitor always gets white, even on a device set to dark.
- The mark, the favicon, the touch icon and the standalone logo files are all built from one drawing by `npm run icons`.

**How it works:**

```
page (src/scripts/converter.ts)
  └─ ConverterPool (src/lib/convert/pool.ts)       1 to 4 workers, a queue for the rest
       └─ worker (src/lib/convert/worker.ts)       one image at a time
            └─ convertImage (src/lib/convert/engine.ts)
                 read first bytes → sniff the real format (src/lib/sniff.ts)
                 decode with the browser's own decoder
                 encode: PNG and JPG by the browser, WebP and AVIF by WebAssembly codecs
```

- The codecs (jSquash builds of libwebp and libavif) are downloaded the first time their format is asked for. Converting to PNG or JPG downloads no codec. The AVIF encoder is 3.5 MB.
- On cross-origin isolated pages the AVIF encoder uses several threads. Without isolation it still works, on one thread.
- The pool converts half as many images at once as the device has cores, between one and four, because each worker holds a whole decoded image in memory.
- A worker whose encoder failed, or that crashed, is replaced. A WebAssembly codec that ran out of memory cannot be used again.

**Known limits:**

- **Only Chrome has been tested** (automated, headless). Firefox and Safari must be checked by hand before launch. The converter needs workers, `OffscreenCanvas` and `createImageBitmap`, and shows a message in browsers without them.
- Converted files carry no metadata. The camera, date and location recorded in a photo are dropped, and so is its colour profile: wide-gamut images come out as sRGB. The first is good for privacy and the second can shift colours slightly. Neither is stated on the site yet.
- Only the first frame of an animated GIF, WebP or AVIF is converted.
- The largest image is whatever the browser's canvas allows, which is smaller on phones. A file that is too large fails with a message.
- A conversion that has started cannot be interrupted. Removing the file discards its result when it arrives.
- HEIC, TIFF and SVG are not read. HEIC and TIFF are recognised so the message can name them.

**Tests:** 31 unit tests (format list, conversion pages, sniffing, file names, the pool with stand-in workers) and 15 browser tests. The browser tests convert every readable format to every writable one and check the results with an independent decoder: format, dimensions and colours. They also cover transparency, photos taken sideways, the quality setting, unreadable and empty files, the ZIP, dropping, removing and clearing, the theme switch and its memory, and that every page loads in Inter without errors under the production headers.

## Milestone 2: import from a link

Every converter gets a field: paste a link to a file and it is added to the list as if it had been dropped.

**What it fetches:**

- An `https` address that answers with a file the tool can read. The type is decided by sniffing the bytes, with the same code the converter uses, never by the address or the `Content-Type` header.
- Nothing else. A web page is refused ("That link is a web page, not a file"). There are no site-specific extractors: the importer never parses a page, calls a platform's API, runs a download tool or works out where a player gets its media. It only passes on what a server hands to any browser as a file.
- Media hosts of streaming platforms whose terms forbid downloading are refused by name, from a short list in configuration, because a direct link to their media is still their media.
- Later, sources whose terms allow downloading can get small adapters (a Wikimedia Commons file page, an Internet Archive item, a podcast feed's enclosure). Each is added only after reading its terms, and listed with a link to them.

**How it works:**

- The page sends the link to `POST /api/import` on the same site. Direct requests from the page to other sites stay blocked by the Content-Security-Policy, which keeps principle 1 enforceable.
- A Worker validates the link, fetches it and streams the file back. It stores nothing and logs no links.
- `wrangler.jsonc` gains `main`, an assets binding and `run_worker_first: ["/api/*"]`. Every other request is still served as a static file without running the Worker, and static requests stay free.

**Safeguards in the Worker:**

- `https` only, default port only, no credentials in the address, address length capped.
- Hosts that are IP addresses, `localhost` or internal names are refused. Redirects are followed by hand, at most three, each checked by the same rules.
- No cookies and no forwarded headers. A fixed `User-Agent` that names the service and links to a page explaining it.
- A time limit for the first byte and a size limit on the body, enforced while streaming, not from the `Content-Length` header alone.
- The response is sent with the sniffed type, `Content-Disposition: attachment`, `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
- A rate limit per visitor (the Workers rate limiting binding), with Turnstile held in reserve if it is abused.

**Messages:** not an https link, a web page, a type this tool cannot read, too large, did not answer, refused host, too many requests.

**Tests:** the link validator is pure functions with unit tests. An integration test runs the Worker locally against a test server that serves a file, a web page, a redirect chain, an oversized file and a slow response.

**Wording on the site:** "Files you choose from your device are never uploaded. A link you import is fetched by our server, which passes the file to your browser and keeps nothing."

## Original roadmap

3. **Audio converter.** Mediabunny (WebCodecs, hardware accelerated, MPL-2.0) first, ffmpeg.wasm for formats it does not cover. Same registry, pool and page template.
4. **Photo to SVG.** A WebAssembly tracer (vtracer), with controls for colour count and detail.
5. **Video converter.** Mediabunny in the browser. A server only if measurement shows browsers cannot cope.

**Backlog,** in rough order of value: HEIC, TIFF and SVG input; resize; a "compress" tool (same format, lower quality); paste from the clipboard; say on the page that metadata is removed; an option to keep it.

## Hosting

- Cloudflare Workers with static assets (`wrangler.jsonc`). No Worker script until milestone 2.
- `public/_headers` sets the security headers, the Content-Security-Policy, cross-origin isolation, and a one-year cache for fingerprinted build files. The browser tests serve the build with the same rules.
- Pages are built as `png-to-jpg.html`, so `/png-to-jpg` is served directly with no redirect.
- The project uses Wrangler, as Cloudflare's Astro guide does. Cloudflare's newer `cf` CLI can adopt this configuration with `cf migrate`.

## Quality gates

`npm test` runs the unit tests. `npm run qa` type-checks the site and the tests, builds, checks that every internal link resolves, and runs the browser tests. CI runs both on every push and pull request.

## Open decisions

These are the owner's to make. None blocks milestone 2.

1. **How the site earns money.** The Content-Security-Policy blocks every third-party script, and cross-origin isolation blocks anything that has not opted in to being embedded. Ad and analytics scripts fail both. The choices are: no third-party scripts (donations, a paid tier, or first-party analytics only); loosen the policy on pages without a converter and keep it on pages with one; or drop isolation site-wide and accept a slower AVIF encoder. This decides the rest of the header policy, so settle it before adding any script.
2. **Legal pages.** A privacy policy and terms of use, including acceptable use for imports. Whether importing calls for a registered copyright agent and a takedown procedure is a question for a lawyer.
3. **Licence notices.** The site redistributes the codecs (jSquash and wasm-feature-detect, Apache-2.0, wrapping libwebp and libavif) and the Inter typeface (OFL-1.1). Add a page with their notices before launch.
4. **Import limits.** The size cap, and whether plain `http` links are ever accepted.
5. **Which browsers are supported.** After the manual Firefox and Safari pass, state the oldest versions the site supports.
6. **The domain.** Add allofthe.tools to Cloudflare, then uncomment `routes` in `wrangler.jsonc`.
