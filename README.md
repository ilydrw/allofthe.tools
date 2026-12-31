# allofthe.tools

File converters that run in the visitor's browser. Image, audio, video and SVG conversions run locally. Only a direct link submitted for import goes to the server.

Built with [Astro](https://astro.build). Cloudflare serves static Astro pages and runs the import Worker for direct links. What is built, what comes next and the decisions still open are in [docs/spec.md](docs/spec.md).

## Develop

Requires Node.js 22.23.4 or later (see `.nvmrc`) and, for the browser tests, Google Chrome.

```sh
npm install
npm run dev            # local dev server at http://localhost:4321
npm run check          # type-check .astro and .ts files
npm test               # unit tests (Node, no build needed)
npm run build          # production build into dist/
npm run test:browser   # converts real images in Chrome against dist/ (build first)
npm run qa             # everything CI runs: type-check, build, link check, browser tests
npm run preview        # serve the production build locally
npm run icons          # rebuild the favicon and logo files after changing the logo
```

The browser tests use the Chrome installed on the machine. Set `CHROME_PATH` to point them at another build.

## What's where

| Path | What it holds |
| --- | --- |
| `src/lib/formats.ts` | **The list of image formats.** The conversion pages, the converter's options, the file picker's filter and the copy on each page all come from it. Start here. |
| `src/lib/conversions.ts` | The pages derived from that list (`/png-to-jpg` and so on) and the notes each one shows. |
| `src/lib/convert/` | The conversion itself. `engine.ts` decodes and encodes one image inside a worker; `pool.ts` runs several workers and queues the rest; `errors.ts` holds every message a failed file can show. |
| `src/lib/sniff.ts` | Reads a file's real format from its first bytes. |
| `src/scripts/converter.ts` | The converter on the page: the file list, the options and the buttons. |
| `src/components/Converter.astro` | The converter's markup. |
| `src/pages/[conversion].astro` | The template every conversion page is built from. |
| `src/config/site.ts` | Navigation and the home page service list. |
| `src/lib/media-formats.ts` | The sound and video formats, their bitrates and their conversion pages. |
| `src/pages/licenses.astro` | The open-source notices, read from the packages themselves. Add an entry when a dependency is sent to browsers. |
| `src/styles/global.css` | All styling: the white and black themes, type and every component. |
| `src/scripts/theme.ts`, `src/scripts/theme-boot.js` | The switch between white and black, and the small script that applies a saved choice before the page is drawn. |
| `src/assets/brand/` | The logo's two drawings: the mark and the name as outlines. Everything else is built from them. |
| `public/brand/`, `public/favicon.svg`, `public/apple-touch-icon.png` | Logo files built by `npm run icons`. Don't edit them by hand. |
| `public/_headers` | Response headers for production, including the Content-Security-Policy. |
| `tests/unit/` | Tests for the format list, sniffing, file names and the worker pool. |
| `tests/browser/` | Tests that convert real images in Chrome under the production headers. |
| `wrangler.jsonc` | Cloudflare assets, import endpoint and rate limit. |

## Common changes

**Add an image format.** Add it to `imageFormats` in `src/lib/formats.ts`. If only browsers' own decoders are needed to read it, set `input: true` and it is done: its conversion pages, links and picker filter appear on the next build. To write it, set `output: true` and add a `case` for it in `encode()` in `src/lib/convert/engine.ts`. Add the format to the fixtures in `tests/browser/helpers/images.mjs` so the browser tests cover it, and teach `src/lib/sniff.ts` its signature.

**Change what a conversion page says.** The sentence about each format is its `summary` in `src/lib/formats.ts`. The bullet points are built by `conversionNotes()` in `src/lib/conversions.ts`.

**Change an error message.** All of them are in `describeError()` in `src/lib/convert/errors.ts`.

**Add a service.** Register it in `src/config/site.ts`, define targets in `src/lib/services.ts` and implement the encoder in `src/lib/convert/`. The common page is `src/pages/[service]-converter.astro`. Exercise new targets with actual files and verify their bytes.

**Import files.** Use `npm run build` followed by `npx wrangler dev` to test the Worker locally. Astro preview alone serves static pages. Only public HTTPS file URLs are accepted. A 50 MB streaming limit and a per-visitor rate limit apply.

**Add a script, font or request from another site.** The Content-Security-Policy in `public/_headers` blocks all of them, on purpose: it is what guarantees a page cannot send a visitor's files anywhere. Cross-origin isolation (the two `Cross-Origin-` headers) additionally blocks anything that has not opted in to being embedded. Read "Open decisions" in `docs/spec.md` first. The browser tests run under these headers, so a rule that breaks the converter fails `npm run qa`.

**Type and colour.** All text is Inter, bundled from `@fontsource-variable/inter` as one variable font. The site is monochrome: white with black text, or black with white text when a visitor uses the switch in the header. Both themes are the custom properties at the top of `src/styles/global.css`, and nothing else in that file names a colour, so a new component works in both as long as it uses `--bg`, `--fg`, `--muted` and `--line`. The policy above allows no inline styles, so style with classes, never with a `style` attribute.

**The theme switch.** Every new visitor gets white, whatever their device is set to. To follow the device instead, have `src/scripts/theme-boot.js` also apply black when `matchMedia('(prefers-color-scheme: dark)')` matches and nothing is saved. The choice is kept in the browser's storage under `theme`.

**Change the logo.** The mark is `src/assets/brand/mark.svg`: a wrench whose ring end is an asterisk, the sign for "all of them". It is drawn lying flat across the middle of a 32 by 32 grid, and its `transform` turns it 45 degrees. Edit it, run `npm run icons`, and commit the files it rebuilds. The header draws the same file inline, in the colour of the text. `src/assets/brand/wordmark.svg` is the name set in Inter Bold with letter-spacing of -0.035em and converted to outlines, so the logo files need no font; redo it if the name ever changes.

## Deploy

```sh
npm run deploy   # builds, then runs `wrangler deploy`
```

Production uses Workers Builds on main with `npm run build` followed by `npx wrangler deploy`. Both custom domains are managed in Cloudflare. The import service uses the ASSETS and IMPORT_LIMIT bindings in wrangler.jsonc.
