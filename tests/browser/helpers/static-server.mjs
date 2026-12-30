import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';

/**
 * Serves the built site the way Cloudflare does, closely enough to test against: /png-to-jpg is
 * answered from png-to-jpg.html, unknown addresses get 404.html, and the rules in dist/_headers
 * are applied. That last part is the point. The Content-Security-Policy and the cross-origin
 * isolation headers decide whether the codecs load at all, so the tests must run under them.
 */

const TYPES = {
	'.css': 'text/css; charset=utf-8',
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.svg': 'image/svg+xml',
	'.txt': 'text/plain; charset=utf-8',
	'.wasm': 'application/wasm',
	'.woff2': 'font/woff2',
	'.xml': 'application/xml',
};

/**
 * Reads the part of Cloudflare's _headers format this site uses: blocks that start with a path
 * ("/*" or "/folder/*") followed by indented "Name: value" lines. Rules for a full address
 * (https://…) apply only on Cloudflare's own hostnames and are skipped.
 */
export function parseHeaderRules(text) {
	const rules = [];
	let current = null;
	for (const line of text.split('\n')) {
		if (!line.trim() || line.trimStart().startsWith('#')) continue;
		if (/^\s/.test(line)) {
			const colon = line.indexOf(':');
			if (!current || colon === -1) throw new Error(`_headers: cannot read "${line.trim()}"`);
			current.headers.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
		} else {
			const pattern = line.trim();
			current = pattern.startsWith('/') ? { pattern, headers: [] } : { pattern, headers: [], skipped: true };
			if (current.pattern.startsWith('/') && !current.pattern.endsWith('/*')) {
				throw new Error(`_headers: the test server only understands patterns ending in /*, not "${pattern}"`);
			}
			rules.push(current);
		}
	}
	return rules.filter((rule) => !rule.skipped);
}

function headersFor(rules, path) {
	const headers = {};
	for (const rule of rules) {
		if (!path.startsWith(rule.pattern.slice(0, -1))) continue;
		for (const [name, value] of rule.headers) headers[name] = value;
	}
	return headers;
}

async function readAsset(root, path) {
	const candidates = path === '/' ? ['index.html'] : [path.slice(1), `${path.slice(1)}.html`];
	for (const candidate of candidates) {
		const file = resolve(root, candidate);
		// Never read outside the site, whatever the address says.
		if (file !== root && !file.startsWith(root + sep)) continue;
		try {
			return { body: await readFile(file), type: TYPES[extname(file)] ?? 'application/octet-stream' };
		} catch {
			// Try the next candidate.
		}
	}
	return null;
}

/** Starts the server on a free port. Returns its address and a way to stop it. */
export async function serve(directory) {
	const root = resolve(directory);
	const rules = parseHeaderRules(await readFile(resolve(root, '_headers'), 'utf8'));

	const server = createServer(async (request, response) => {
		try {
			const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
			const asset = await readAsset(root, path);
			const found = asset ?? (await readAsset(root, '/404'));
			response.writeHead(asset ? 200 : 404, { 'Content-Type': found?.type ?? 'text/plain', ...headersFor(rules, path) });
			response.end(found?.body ?? 'Not found');
		} catch (error) {
			response.writeHead(500, { 'Content-Type': 'text/plain' });
			response.end(String(error));
		}
	});

	await new Promise((ready, failed) => {
		server.once('error', failed);
		server.listen(0, '127.0.0.1', ready);
	});
	const { port } = server.address();
	return {
		url: `http://127.0.0.1:${port}`,
		close: () =>
			new Promise((closed) => {
				server.close(closed);
				// Browsers hold connections open. Without this, close() waits for them to time out.
				server.closeAllConnections();
			}),
	};
}
