import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { importFile, publicLink } from '../../src/import-worker.ts';

test('only direct public HTTPS names are accepted, including after redirects', async () => {
	for (const url of ['http://example.com/a', 'https://user@host.org/a', 'https://example.org:8080',
		'https://127.0.0.1', 'https://[::1]', 'https://localhost', 'https://a.local', 'https://test.internal',
		'https://media.googlevideo.com/video', 'https://example.org/' + 'a'.repeat(2048)]) {
		assert.equal(publicLink(url), null, url);
	}
	let calls = 0;
	const result = await importFile('https://example.org', async () => {
		calls++;
		return Response.redirect('https://localhost');
	});
	assert.equal(calls, 1);
	assert.equal(result.status, 400);
});

test('import follows relative redirects and detects the file across chunk boundaries', async () => {
	const bytes = new Uint8Array(10000);
	bytes.set([137,80,78,71,13,10,26,10]);
	const response = await importFile('https://example.org/start', async url => {
		if (String(url).endsWith('/start')) return new Response(null, { status: 302, headers: {location: '/file'} });
		assert.equal(String(url), 'https://example.org/file');
		return new Response(new ReadableStream({
			start(controller) {
				controller.enqueue(bytes.slice(0,3));
				controller.enqueue(bytes.slice(3));
				controller.close();
			},
		}));
	});
	assert.equal(response.headers.get('content-type'), 'image/png');
	assert.equal(response.headers.get('cache-control'), 'no-store');
	assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
});

test('invalid responses, oversized files and redirect loops are refused', async () => {
	const link = 'https://example.org/a';
	assert.equal((await importFile(link, async () => new Response('<html>'))).status, 415);
	assert.equal((await importFile(link, async () => Response.redirect(link))).status, 400);
	assert.equal((await importFile(link, async () => new Response('large', { headers: {'content-length':'50000001'} }))).status, 413);
	const oversized = await importFile(link, async () => new Response(new ReadableStream({
		start(controller) { controller.enqueue(new TextEncoder().encode('RIFF....WAVE')); },
		pull(controller) { controller.enqueue(new Uint8Array(1000000)); },
	})));
	await assert.rejects(oversized.arrayBuffer(), /too large/);
});

test('only same-origin POST requests within the visitor limit can trigger a fetch', async () => {
	const url = 'https://allofthe.tools/api/import';
	const env = { ASSETS: {fetch: async () => new Response('asset')}, IMPORT_LIMIT: { limit: async () => ({ success: false }) } };
	assert.equal((await worker.fetch(new Request(url), env)).status, 405);
	const post = (origin: string) => new Request(url, { method: 'POST', headers: {origin, 'content-length': '3'}, body: 'abc' });
	assert.equal((await worker.fetch(post('https://example.org'), env)).status, 403);
	assert.equal((await worker.fetch(post('https://allofthe.tools'), env)).status, 429);
});

test('an imported file is named after the last part of its link', async () => {
	const { importedName } = await import('../../src/scripts/intake.ts');
	assert.equal(importedName('https://example.org/a/photo.png?size=large#top'), 'photo.png');
	assert.equal(importedName('https://example.org/a/My%20photo%20%C3%A9.png'), 'My photo é.png');
	assert.equal(importedName('https://example.org/a%2Fb.png'), 'a_b.png');
	assert.equal(importedName('https://example.org/100%25.png'), '100%.png');
	assert.equal(importedName('https://example.org/%E0%A4%A.png'), '%E0%A4%A.png');
	assert.equal(importedName('https://example.org/'), 'import');
});
