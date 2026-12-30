import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import { BLUE, GREEN, RED, halfTransparentPng, inspect, isNear, noisePng, sidewaysJpg, twoToneInEveryFormat, zipEntryNames } from './helpers/images.mjs';
import { serve } from './helpers/static-server.mjs';

/**
 * Converts real images in a real browser against the production build (run `npm run build`
 * first), served with the production response headers.
 *
 * It drives the Chrome that is installed on the machine. Set CHROME_PATH to use another build.
 */

const TEST_TIMEOUT_MS = 180_000;
/** How far a colour may drift through a lossy format and still count as the same colour. */
const LOSSY_TOLERANCE = 45;

let server;
let browser;

before(async () => {
	server = await serve(fileURLToPath(new URL('../../dist', import.meta.url)));
	browser = await chromium.launch({
		...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
		// Containers give Chrome a tiny /dev/shm, which it otherwise uses for decoded images.
		args: ['--disable-dev-shm-usage'],
	});
});

after(async () => {
	await browser?.close();
	await server?.close();
});

/** Opens a page of the site and records anything that goes wrong on it. Pass a page to stay in the same browser profile. */
async function open(path, existingPage) {
	const context = existingPage?.context() ?? (await browser.newContext({ acceptDownloads: true }));
	const page = existingPage ?? (await context.newPage());
	const problems = [];
	const requested = [];
	page.on('request', (request) => requested.push(new URL(request.url()).pathname));
	page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
	page.on('console', (message) => {
		if (message.type() === 'error') problems.push(`console: ${message.text()}`);
	});
	page.on('requestfailed', (request) => problems.push(`failed request: ${request.url()} ${request.failure()?.errorText ?? ''}`));
	const response = await page.goto(server.url + path);
	assert.equal(response?.status(), 200, `${path} should load`);
	return { page, problems, requested, close: () => context.close() };
}

/** The page's background and text colour, as the browser resolved them. */
function colours(page) {
	return page.evaluate(() => {
		const style = getComputedStyle(document.documentElement);
		return { background: style.backgroundColor, text: style.color };
	});
}

async function setQuality(page, value) {
	await page.locator('[data-quality]').evaluate((slider, quality) => {
		slider.value = String(quality);
		slider.dispatchEvent(new Event('input', { bubbles: true }));
		slider.dispatchEvent(new Event('change', { bubbles: true }));
	}, value);
}

/** Adds files, converts them, and waits until none is still waiting or converting. */
async function convert(page, files, target) {
	await page.setInputFiles('[data-input]', files.map(({ name, mimeType, buffer }) => ({ name, mimeType, buffer })));
	if (target) await page.selectOption('[data-target]', target);
	await page.click('[data-convert]');
	await page.waitForFunction(
		() => document.querySelectorAll('.row').length > 0 && !document.querySelector('.row:is([data-status="ready"], [data-status="waiting"], [data-status="converting"])'),
		null,
		{ timeout: TEST_TIMEOUT_MS },
	);
}

/** What each row of the list shows. */
async function rows(page) {
	return page.locator('.row').evaluateAll((elements) =>
		elements.map((row) => ({
			name: row.querySelector('[data-name]').textContent,
			status: row.dataset.status,
			detail: row.querySelector('[data-detail]').textContent,
			downloadName: row.querySelector('[data-download]').hidden ? null : row.querySelector('[data-download]').download,
		})),
	);
}

/** Clicks a row's Download button and returns the file the browser saved. */
async function download(page, rowIndex) {
	const [saved] = await Promise.all([page.waitForEvent('download'), page.locator('.row').nth(rowIndex).locator('[data-download]').click()]);
	return { name: saved.suggestedFilename(), buffer: await readFile(await saved.path()) };
}

test('pages load cleanly under the production headers', { timeout: TEST_TIMEOUT_MS }, async () => {
	for (const path of ['/', '/image-converter', '/png-to-webp', '/mp4-to-mp3', '/webm-to-mp4', '/licenses']) {
		const { page, problems, close } = await open(path);
		// The stylesheet and the typeface arriving proves the page's own files pass the Content-Security-Policy.
		assert.deepEqual(await colours(page), { background: 'rgb(255, 255, 255)', text: 'rgb(0, 0, 0)' }, `${path} is white with black text`);
		const inter = await page.evaluate(async () => {
			const loaded = [...(await document.fonts.ready)].filter((face) => face.status === 'loaded').map((face) => face.family.replaceAll('"', ''));
			return { loaded: loaded.includes('Inter Variable'), used: getComputedStyle(document.body).fontFamily.includes('Inter Variable') };
		});
		assert.deepEqual(inter, { loaded: true, used: true }, `${path} is set in Inter`);
		assert.deepEqual(problems, [], `${path} has no errors`);
		await close();
	}

	const { page, close } = await open('/image-converter');
	assert.equal(await page.evaluate(() => crossOriginIsolated), true, 'the AVIF encoder needs isolation to use threads');
	assert.equal(await page.locator('[data-unsupported]').isHidden(), true);
	assert.equal(await page.locator('[data-convert]').isDisabled(), true, 'nothing to convert yet');
	await close();
});

test('the switch turns the site black with white text and the choice is remembered', { timeout: TEST_TIMEOUT_MS }, async () => {
	const WHITE = { background: 'rgb(255, 255, 255)', text: 'rgb(0, 0, 0)' };
	const BLACK = { background: 'rgb(0, 0, 0)', text: 'rgb(255, 255, 255)' };
	const { page, problems, close } = await open('/');
	const control = page.getByRole('switch', { name: 'Dark mode' });

	assert.equal(await control.getAttribute('aria-checked'), 'false');
	assert.deepEqual(await colours(page), WHITE);

	await control.click();
	assert.equal(await control.getAttribute('aria-checked'), 'true');
	assert.deepEqual(await colours(page), BLACK);
	assert.equal(await page.locator('meta[name="theme-color"]').getAttribute('content'), '#000000');
	// The logo is drawn in the text colour, so it inverts with everything else.
	assert.equal(await page.locator('.logo__mark').evaluate((mark) => getComputedStyle(mark).fill), 'rgb(255, 255, 255)');

	// The choice follows the visitor to other pages and survives a reload.
	await page.goto(`${server.url}/png-to-webp`);
	assert.deepEqual(await colours(page), BLACK);
	assert.equal(await control.getAttribute('aria-checked'), 'true');
	await page.reload();
	assert.deepEqual(await colours(page), BLACK);

	// It is applied by a script that runs before the page is drawn. A deferred or module script
	// would let the page appear white first.
	const first = await page.locator('head script').first().evaluate((script) => ({ src: script.src, type: script.type, defer: script.defer, async: script.async }));
	assert.match(first.src, /theme-boot/);
	assert.deepEqual([first.type, first.defer, first.async], ['', false, false]);

	// The converter works the same in black.
	const [png] = await twoToneInEveryFormat();
	await convert(page, [png]);
	assert.deepEqual((await rows(page)).map((row) => row.status), ['done']);

	await control.click();
	assert.equal(await control.getAttribute('aria-checked'), 'false');
	assert.deepEqual(await colours(page), WHITE);
	await page.reload();
	assert.deepEqual(await colours(page), WHITE, 'switching back is remembered too');
	assert.deepEqual(problems, []);
	await close();
});

test('a new visitor gets white even on a device set to dark', { timeout: TEST_TIMEOUT_MS }, async () => {
	const context = await browser.newContext({ colorScheme: 'dark' });
	const page = await context.newPage();
	await page.goto(`${server.url}/`);
	assert.deepEqual(await colours(page), { background: 'rgb(255, 255, 255)', text: 'rgb(0, 0, 0)' });
	await context.close();
});

test('an unknown address gets the not-found page', { timeout: TEST_TIMEOUT_MS }, async () => {
	const context = await browser.newContext();
	const page = await context.newPage();
	const response = await page.goto(`${server.url}/no-such-tool`);
	assert.equal(response?.status(), 404);
	assert.equal(await page.locator('h1').textContent(), 'No such page');
	await context.close();
});

for (const target of ['png', 'jpeg', 'webp', 'avif']) {
	test(`reads every input format and writes ${target}`, { timeout: TEST_TIMEOUT_MS }, async () => {
		const { page, problems, requested, close } = await open('/image-converter');
		const sources = await twoToneInEveryFormat();
		await convert(page, sources, target);

		const listed = await rows(page);
		assert.deepEqual(listed.map((row) => row.status), sources.map(() => 'done'), JSON.stringify(listed));

		const extension = target === 'jpeg' ? 'jpg' : target;
		for (const [index, source] of sources.entries()) {
			const saved = await download(page, index);
			assert.equal(saved.name, source.name.replace(/\.\w+$/, `.${extension}`));

			const image = await inspect(saved.buffer);
			assert.equal(image.format, target, `${source.name} to ${target}`);
			assert.deepEqual([image.width, image.height], [48, 32], `${source.name} keeps its size`);
			// Only a lossless source written to PNG must match exactly.
			const tolerance = target === 'png' && source.lossless ? 0 : LOSSY_TOLERANCE;
			assert.ok(isNear(image.pixel(8, 16), RED, tolerance), `${source.name} to ${target}: left is red, got ${image.pixel(8, 16)}`);
			assert.ok(isNear(image.pixel(40, 16), BLUE, tolerance), `${source.name} to ${target}: right is blue, got ${image.pixel(40, 16)}`);
		}
		assert.match(await page.locator('[data-summary]').textContent(), /^6 converted$/);
		if (target === 'avif') {
			// Without cross-origin isolation the encoder silently falls back to one thread.
			assert.ok(requested.some((path) => /avif_enc_mt-[\w-]+\.wasm$/.test(path)), 'the threaded AVIF encoder was loaded');
		}
		// A codec is fetched only when its format is asked for.
		const codecs = requested.filter((path) => path.endsWith('.wasm'));
		// Parallel workers each load their own instance of the same encoder.
		assert.ok(codecs.length <= await page.evaluate(() => Math.max(1, Math.min(4, Math.floor(navigator.hardwareConcurrency / 2)))));
		assert.equal(new Set(codecs).size, target === 'png' || target === 'jpeg' ? 0 : 1, `codecs loaded for ${target}: ${codecs}`);
		assert.deepEqual(problems, []);
		await close();
	});
}

test('transparency survives where the format has it and becomes white where it does not', { timeout: TEST_TIMEOUT_MS }, async () => {
	for (const target of ['png', 'webp', 'avif', 'jpeg']) {
		const { page, problems, close } = await open('/image-converter');
		await convert(page, [await halfTransparentPng()], target);
		const image = await inspect((await download(page, 0)).buffer);
		const [r, g, b, alpha] = image.pixel(5, 20);
		if (target === 'jpeg') {
			assert.ok(isNear([r, g, b], [255, 255, 255], 8), `transparent areas are white in a JPG, got ${[r, g, b]}`);
			assert.equal(alpha, 255);
		} else {
			assert.equal(alpha, 0, `${target} keeps transparency`);
		}
		assert.ok(isNear(image.pixel(35, 20), GREEN, LOSSY_TOLERANCE), `${target} keeps the opaque half`);
		assert.deepEqual(problems, []);
		await close();
	}
});

test('a photo taken sideways comes out upright', { timeout: TEST_TIMEOUT_MS }, async () => {
	const { page, problems, close } = await open('/jpg-to-png');
	await convert(page, [await sidewaysJpg()]);
	const image = await inspect((await download(page, 0)).buffer);
	assert.deepEqual([image.width, image.height], [20, 60]);
	assert.ok(isNear(image.pixel(10, 5), RED, LOSSY_TOLERANCE), `red is at the top, got ${image.pixel(10, 5)}`);
	assert.ok(isNear(image.pixel(10, 50), BLUE, LOSSY_TOLERANCE), `blue is at the bottom, got ${image.pixel(10, 50)}`);
	assert.deepEqual(problems, []);
	await close();
});

test('the quality setting reaches every lossy encoder', { timeout: TEST_TIMEOUT_MS }, async () => {
	const noise = await noisePng();
	for (const target of ['jpeg', 'webp', 'avif']) {
		const { page, problems, close } = await open('/image-converter');
		await page.setInputFiles('[data-input]', [noise]);
		await page.selectOption('[data-target]', target);

		await setQuality(page, 90);
		await page.click('[data-convert]');
		await page.waitForSelector('[data-download]:visible');
		const fine = (await download(page, 0)).buffer.length;

		// Changing an option sends the file back to "ready", so Convert runs it again.
		await setQuality(page, 15);
		assert.equal((await rows(page))[0].status, 'ready');
		await page.click('[data-convert]');
		await page.waitForSelector('.row[data-status="done"]', { timeout: TEST_TIMEOUT_MS });
		const coarse = (await download(page, 0)).buffer.length;

		assert.ok(coarse < fine * 0.8, `${target}: quality 15 (${coarse} bytes) should be well under quality 90 (${fine} bytes)`);
		assert.deepEqual(problems, []);
		await close();
	}
});

test('files that cannot be converted say why and do not stop the others', { timeout: TEST_TIMEOUT_MS }, async () => {
	const { page, problems, close } = await open('/image-converter');
	const [good] = await twoToneInEveryFormat();
	await convert(
		page,
		[
			{ name: 'notes.png', mimeType: 'image/png', buffer: Buffer.from('These are notes, not pixels.') },
			good,
			{ name: 'nothing.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(0) },
			{ name: 'iphone.heic', mimeType: 'image/heic', buffer: Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(4), Buffer.from('mif1heic'), Buffer.alloc(64)]) },
		],
		'webp',
	);

	const listed = await rows(page);
	assert.deepEqual(listed.map((row) => row.status), ['failed', 'done', 'failed', 'failed']);
	assert.equal(listed[0].detail, 'This is not an image this browser can open.');
	assert.equal(listed[2].detail, 'This file is empty.');
	assert.equal(listed[3].detail, 'This browser cannot open HEIC photos.');
	assert.equal(listed[0].downloadName, null);
	assert.equal(listed[1].downloadName, 'two-tone.webp');
	assert.equal(await page.locator('[data-summary]').textContent(), '1 converted, 3 failed');
	// Failed files can be tried again, so Convert offers them.
	assert.equal(await page.locator('[data-convert]').textContent(), 'Convert 3 files');
	assert.deepEqual(problems, []);
	await close();
});

test('a conversion page starts on its own format', { timeout: TEST_TIMEOUT_MS }, async () => {
	const lossy = await open('/png-to-webp');
	assert.equal(await lossy.page.locator('h1').textContent(), 'PNG to WebP');
	assert.equal(await lossy.page.locator('[data-target]').inputValue(), 'webp');
	assert.equal(await lossy.page.locator('[data-quality-field]').isVisible(), true);
	assert.equal(await lossy.page.locator('[data-quality-value]').textContent(), '80');
	// Each format has its own starting quality.
	await lossy.page.selectOption('[data-target]', 'avif');
	assert.equal(await lossy.page.locator('[data-quality-value]').textContent(), '60');
	await lossy.close();

	const lossless = await open('/jpg-to-png');
	assert.equal(await lossless.page.locator('[data-target]').inputValue(), 'png');
	assert.equal(await lossless.page.locator('[data-quality-field]').isVisible(), false, 'PNG has no quality setting');
	await lossless.close();
});

test('Download all saves one ZIP, renaming files that would collide', { timeout: TEST_TIMEOUT_MS }, async () => {
	const { page, problems, close } = await open('/image-converter');
	const [png, jpg, webp] = await twoToneInEveryFormat();
	assert.equal(await page.locator('[data-download-all]').isHidden(), true);
	await convert(page, [png, jpg, webp], 'avif');

	const [saved] = await Promise.all([page.waitForEvent('download'), page.click('[data-download-all]')]);
	assert.equal(saved.suggestedFilename(), 'converted-images.zip');
	const archive = await readFile(await saved.path());
	assert.deepEqual(zipEntryNames(archive), ['two-tone.avif', 'two-tone (2).avif', 'two-tone (3).avif']);
	assert.deepEqual(problems, []);
	await close();
});

test('files can be dropped anywhere on the page, removed one at a time, or cleared', { timeout: TEST_TIMEOUT_MS }, async () => {
	const { page, problems, close } = await open('/image-converter');
	const [png, jpg] = await twoToneInEveryFormat();

	await page.evaluate(
		(files) => {
			const transfer = new DataTransfer();
			for (const { name, mimeType, bytes } of files) transfer.items.add(new File([new Uint8Array(bytes)], name, { type: mimeType }));
			document.querySelector('footer').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
		},
		[png, jpg].map(({ name, mimeType, buffer }) => ({ name, mimeType, bytes: [...buffer] })),
	);
	assert.deepEqual((await rows(page)).map((row) => [row.name, row.status]), [['two-tone.png', 'ready'], ['two-tone.jpg', 'ready']]);
	assert.equal(await page.locator('[data-convert]').textContent(), 'Convert 2 files');

	await page.locator('.row').first().locator('[data-remove]').click();
	assert.deepEqual((await rows(page)).map((row) => row.name), ['two-tone.jpg']);
	assert.equal(await page.locator('[data-convert]').textContent(), 'Convert 1 file');

	await page.click('[data-clear]');
	assert.equal(await page.locator('.row').count(), 0);
	assert.equal(await page.locator('[data-clear]').isHidden(), true);
	assert.equal(await page.locator('[data-convert]').isDisabled(), true);
	assert.deepEqual(problems, []);
	await close();
});

test('detects a mislabeled PNG and exports seven padded ICO frames', async () => {
	const { page, close } = await open('/image-converter');
	assert.equal(await page.isHidden('[data-target]'), true);
	const [png] = await twoToneInEveryFormat();
	await convert(page, [{...png, name: 'logo.jpg', mimeType: 'image/jpeg'}], 'ico');
	assert.match((await rows(page))[0].detail, /^PNG/);
	const {name, buffer} = await download(page, 0);
	assert.equal(name, 'logo.ico');
	assert.deepEqual([...buffer.subarray(0,6)], [0,0,1,0,7,0]);
	for (const [i, size] of [16,24,32,48,64,128,256].entries()) {
		const index = 6 + i * 16;
		assert.equal(buffer[index] || 256, size);
		const offset = buffer.readUInt32LE(index + 12);
		const frame = await inspect(buffer.subarray(offset, offset + buffer.readUInt32LE(index + 8)));
		assert.deepEqual([frame.format, frame.width, frame.height], ['png', size, size]);
		assert.equal(frame.pixel(0,0)[3], 0);
		assert.equal(frame.pixel(size / 2, size / 2)[3], 255);
	}
	await close();
});

test('traces actual vector paths and reads the saved SVG back into PNG', async () => {
	const { page, close } = await open('/svg-converter');
	const [png] = await twoToneInEveryFormat();
	await convert(page, [png], 'svg');
	const vector = await download(page, 0);
	assert.match(vector.buffer.toString(), /<path/);
	await page.click('[data-clear]');
	await convert(page, [{...vector, mimeType:'image/svg+xml'}], 'png');
	const image = await inspect((await download(page,0)).buffer);
	assert.deepEqual([image.width, image.height], [48,32]);
	await close();
});

test('audio is converted locally from WAV to MP3 and back', async () => {
	const { page, close, problems } = await open('/audio-converter');
	const buffer = Buffer.alloc(44 + 44100);
	buffer.write('RIFF');
	buffer.writeUInt32LE(buffer.length - 8, 4);
	buffer.write('WAVEfmt ', 8);
	buffer.writeUInt32LE(16, 16);
	buffer.writeUInt16LE(1, 20);
	buffer.writeUInt16LE(1, 22);
	buffer.writeUInt32LE(44100, 24);
	buffer.writeUInt32LE(88200, 28);
	buffer.writeUInt16LE(2, 32);
	buffer.writeUInt16LE(16, 34);
	buffer.write('data', 36);
	buffer.writeUInt32LE(buffer.length - 44, 40);
	await convert(page, [{buffer, name:'sample.wav', mimeType:'audio/wav'}], 'mp3');
	assert.equal((await rows(page))[0].status, 'done', problems.join(' '));
	const saved = await download(page, 0);
	await page.click('[data-clear]');
	await convert(page, [{...saved, mimeType:'audio/mpeg'}], 'wav');
	assert.equal((await download(page,0)).buffer.toString('ascii', 8,12), 'WAVE');
	await close();
});

/** A half-second tone as a WAV file. */
function toneWav() {
	const samples = 22050;
	const buffer = Buffer.alloc(44 + samples * 2);
	buffer.write('RIFF');
	buffer.writeUInt32LE(buffer.length - 8, 4);
	buffer.write('WAVEfmt ', 8);
	buffer.writeUInt32LE(16, 16);
	buffer.writeUInt16LE(1, 20);
	buffer.writeUInt16LE(1, 22);
	buffer.writeUInt32LE(44100, 24);
	buffer.writeUInt32LE(88200, 28);
	buffer.writeUInt16LE(2, 32);
	buffer.writeUInt16LE(16, 34);
	buffer.write('data', 36);
	buffer.writeUInt32LE(samples * 2, 40);
	for (let i = 0; i < samples; i++) buffer.writeInt16LE(Math.round(8000 * Math.sin(i / 16)), 44 + i * 2);
	return { buffer, name: 'tone.wav', mimeType: 'audio/wav' };
}

test('MP4 and MOV are written as H.264 and AAC, whatever the source held', { timeout: TEST_TIMEOUT_MS }, async () => {
	// VP9 video and Opus sound: both fit in an MP4 unchanged, and then play in few of the places an MP4 is wanted for.
	const clip = { buffer: await readFile(new URL('./fixtures/clip.webm', import.meta.url)), name: 'clip.webm', mimeType: 'video/webm' };
	for (const target of ['mp4', 'mov']) {
		const { page, problems, close } = await open('/video-converter');
		await convert(page, [clip], target);
		assert.equal((await rows(page))[0].status, 'done', `${target}: ${(await rows(page))[0].detail} ${problems.join(' ')}`);
		const { name, buffer } = await download(page, 0);
		assert.equal(name, `clip.${target}`);
		assert.equal(buffer.toString('latin1', 4, 8), 'ftyp');
		for (const codec of ['avc1', 'mp4a']) assert.ok(buffer.includes(codec), `${target} has a ${codec} track`);
		for (const codec of ['vp09', 'Opus']) assert.ok(!buffer.includes(codec), `${target} has no ${codec} track`);
		assert.deepEqual(problems, []);
		await close();
	}
});

test('M4A is written in browsers that have no AAC encoder of their own', { timeout: TEST_TIMEOUT_MS }, async () => {
	const { page, problems, close } = await open('/audio-converter');
	await convert(page, [toneWav()], 'm4a');
	assert.equal((await rows(page))[0].status, 'done', `${(await rows(page))[0].detail} ${problems.join(' ')}`);
	const { name, buffer } = await download(page, 0);
	assert.equal(name, 'tone.m4a');
	assert.equal(buffer.toString('latin1', 4, 8), 'ftyp');
	assert.ok(buffer.includes('mp4a'));
	assert.deepEqual(problems, []);
	await close();
});

test('an SVG is drawn at the width asked for, not enlarged from its own size', { timeout: TEST_TIMEOUT_MS }, async () => {
	const icon = {
		name: 'dot.svg',
		mimeType: 'image/svg+xml',
		buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="10" fill="rgb(200,30,40)"/></svg>'),
	};
	// Ten pixels either side of the circle's edge. Enlarged from 24 pixels, the edge would be a blur twice that wide.
	const sharp = (image, size) => {
		const middle = size / 2;
		const edge = middle - (size * 10) / 24;
		const step = size / 48;
		assert.ok(isNear(image.pixel(Math.round(edge + step), middle), RED, 2), `inside the edge at ${size}`);
		assert.equal(image.pixel(Math.round(edge + step), middle)[3], 255, `opaque inside the edge at ${size}`);
		assert.equal(image.pixel(Math.round(edge - step), middle)[3], 0, `clear outside the edge at ${size}`);
	};

	const { page, problems, close } = await open('/svg-converter');
	await page.setInputFiles('[data-input]', [icon]);
	// An SVG added to the SVG tool is for exporting, so the tool moves off "trace to SVG".
	await page.waitForFunction(() => document.querySelector('[data-target]').value === 'png');
	await page.click('[data-convert]');
	await page.waitForSelector('[data-download]:visible');
	const own = await inspect((await download(page, 0)).buffer);
	assert.deepEqual([own.width, own.height], [24, 24], 'its own size when no width is set');

	await page.fill('[data-resize] input', '480');
	await page.click('[data-convert]');
	await page.waitForSelector('[data-download]:visible');
	const wide = await inspect((await download(page, 0)).buffer);
	assert.deepEqual([wide.format, wide.width, wide.height], ['png', 480, 480]);
	sharp(wide, 480);

	await page.selectOption('[data-target]', 'ico');
	await page.click('[data-convert]');
	await page.waitForSelector('[data-download]:visible');
	const { buffer } = await download(page, 0);
	const largest = 6 + 6 * 16;
	const offset = buffer.readUInt32LE(largest + 12);
	sharp(await inspect(buffer.subarray(offset, offset + buffer.readUInt32LE(largest + 8))), 256);
	assert.deepEqual(problems, []);
	await close();
});

test('an audio or video conversion page shows its own tool, set to its own format', async () => {
	for (const [path, tool, target, current] of [['/mp4-to-mp3', 'audio', 'mp3', 'Audio'], ['/webm-to-mp4', 'video', 'mp4', 'Video'], ['/png-to-jpg', 'image', 'jpeg', 'Image']]) {
		const { page, problems, close } = await open(path);
		assert.equal(await page.getAttribute('[data-converter]', 'data-converter'), tool, path);
		assert.equal(await page.inputValue('[data-target]'), target, path);
		assert.deepEqual(await page.locator('.masthead [aria-current="page"]').allTextContents(), [current], path);
		assert.deepEqual(problems, []);
		await close();
	}
});

test('the bitrate setting reaches the audio encoders, and Auto copies sound that already fits', { timeout: TEST_TIMEOUT_MS }, async () => {
	const sizes = {};
	for (const target of ['mp3', 'm4a', 'ogg']) {
		const { page, problems, close } = await open('/audio-converter');
		await page.setInputFiles('[data-input]', [toneWav()]);
		await page.selectOption('[data-target]', target);
		const rates = await page.locator('[data-bitrate] option').evaluateAll((options) => options.map((option) => Number(option.value)));
		assert.equal(rates[0], 0, 'Auto comes first');
		const [low, high] = [rates[1], rates.at(-1)];
		const converted = async (rate) => {
			await page.selectOption('[data-bitrate]', String(rate));
			await page.click('[data-convert]');
			await page.waitForSelector('[data-download]:visible');
			return download(page, 0);
		};
		const small = await converted(low);
		const large = await converted(high);
		// The tone lasts half a second, so a file is its bitrate times that, plus the container.
		assert.ok(small.buffer.length < (low * 1000) / 8 / 2 * 1.5 + 2500, `${target} at ${low} kbit/s is ${small.buffer.length} bytes`);
		assert.ok(large.buffer.length > small.buffer.length * 1.4, `${target}: ${high} kbit/s (${large.buffer.length}) is larger than ${low} kbit/s (${small.buffer.length})`);
		sizes[target] = small;
		assert.deepEqual(problems, []);
		await close();
	}

	// Already an MP3: Auto hands it back untouched instead of encoding it again at 192 kbit/s.
	const { page, problems, close } = await open('/audio-converter');
	await convert(page, [{ ...sizes.mp3, mimeType: 'audio/mpeg' }], 'mp3');
	assert.equal(await page.inputValue('[data-bitrate]'), '0');
	const copy = await download(page, 0);
	assert.ok(Math.abs(copy.buffer.length - sizes.mp3.buffer.length) < 600, `copied MP3 is ${copy.buffer.length} bytes, the original ${sizes.mp3.buffer.length}`);
	// WAV has no bitrate.
	await page.selectOption('[data-target]', 'wav');
	assert.equal(await page.isHidden('[data-bitrate-field]'), true);
	assert.deepEqual(problems, []);
	await close();
});

test('MKV keeps H.264 and AAC as they are instead of encoding the sound again', { timeout: TEST_TIMEOUT_MS }, async () => {
	const clip = { buffer: await readFile(new URL('./fixtures/clip.mp4', import.meta.url)), name: 'clip.mp4', mimeType: 'video/mp4' };
	const { page, problems, close } = await open('/video-converter');
	await convert(page, [clip], 'mkv');
	assert.equal((await rows(page))[0].status, 'done', `${(await rows(page))[0].detail} ${problems.join(' ')}`);
	const { name, buffer } = await download(page, 0);
	assert.equal(name, 'clip.mkv');
	for (const codec of ['V_MPEG4/ISO/AVC', 'A_AAC']) assert.ok(buffer.includes(codec), `has a ${codec} track`);
	assert.ok(!buffer.includes('A_OPUS'), 'the sound was not re-encoded as Opus');
	assert.deepEqual(problems, []);
	await close();
});
