import { detect } from './lib/detect.ts';

interface Bindings {
	ASSETS: { fetch(request: Request): Promise<Response> };
	IMPORT_LIMIT: { limit(options: { key: string }): Promise<{success: boolean}> };
}

const MAX_BYTES = 50_000_000;
const blocked = ['localhost', 'local', 'internal', 'lan', 'home', 'arpa', 'invalid', 'onion',
	'youtube.com', 'youtu.be', 'googlevideo.com', 'spotify.com', 'scdn.co', 'tiktok.com',
	'tiktokcdn.com', 'twitch.tv', 'ttvnw.net', 'soundcloud.com', 'sndcdn.com', 'netflix.com'];

export function publicLink(address: string, base?: URL): URL | null {
	if (!address.trim() || address.length > 2048 || !URL.canParse(address, base)) return null;
	const url = new URL(address, base);
	const host = url.hostname;
	if (url.protocol !== 'https:' || url.port || url.username || url.password || url.href.length > 2048) return null;
	// URL canonicalizes numeric IPv4 forms. Require a DNS name with a nonnumeric suffix.
	if (!/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]+$/.test(host)) return null;
	if (blocked.some(domain => host === domain || host.endsWith('.' + domain))) return null;
	return url;
}

function error(message: string, status = 400) {
	return new Response(message, { status, headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain;charset=UTF-8' } });
}

export async function importFile(address: string, fetchFile = fetch): Promise<Response> {
	let url = publicLink(address);
	const signal = AbortSignal.timeout(30000);
	for (let hop = 0; hop <= 3; hop++) {
		if (!url) return error('Use a direct HTTPS link to a public file.');
		const response = await fetchFile(url, {
			redirect: 'manual', signal, cache: 'no-store',
			headers: { 'User-Agent': 'AllOfThe.Tools/1.0 (+https://allofthe.tools/)' },
		});
		if ([301, 302, 303, 307, 308].includes(response.status)) {
			await response.body?.cancel();
			url = publicLink(response.headers.get('location') ?? '', url);
			continue;
		}
		if (!response.ok || !response.body) {
			await response.body?.cancel();
			return error('The file is unavailable. Check the link.', 502);
		}
		const reader = response.body.getReader();
		if (Number(response.headers.get('content-length')) > MAX_BYTES) {
			await reader.cancel();
			return error('Link imports are limited to 50 MB.', 413);
		}
		// Network chunk boundaries can split even a short file signature.
		const head = new Uint8Array(4096);
		let length = 0;
		let remainder: Uint8Array | undefined;
		while (length < head.length) {
			const { done, value } = await reader.read();
			if (done) break;
			const take = Math.min(value.length, head.length - length);
			head.set(value.subarray(0, take), length);
			length += take;
			if (take < value.length) remainder = value.subarray(take);
		}
		const type = detect(head.subarray(0, length));
		if (!type) {
			await reader.cancel();
			return error('That link is a web page or an unsupported file.', 415);
		}
		const stream = new ReadableStream<Uint8Array>({
			start(controller) { controller.enqueue(head.subarray(0, length)); },
			async pull(controller) {
				const chunk = remainder ?? (await reader.read()).value;
				remainder = undefined;
				if (!chunk) return controller.close();
				length += chunk.length;
				if (length > MAX_BYTES) {
					controller.error(new Error('Import too large'));
					await reader.cancel();
				} else controller.enqueue(chunk);
			},
			cancel: () => reader.cancel(),
		});
		return new Response(stream, { headers: {
			'Content-Type': type.mime, 'Content-Disposition': 'attachment',
			'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
			'Content-Security-Policy': "default-src 'none'; sandbox",
		} });
	}
	return error('Too many redirects. Use a direct file link.');
}

export default {
	async fetch(request: Request, env: Bindings): Promise<Response> {
		const url = new URL(request.url);
		if (url.pathname !== '/api/import') return env.ASSETS.fetch(request);
		if (request.method !== 'POST') return error('POST required.', 405);
		if (request.headers.get('origin') !== url.origin) return error('Import from this site only.', 403);
		const size = Number(request.headers.get('content-length'));
		if (!size || size > 8192) return error('Provide a link up to 2048 characters.');
		const key = request.headers.get('CF-Connecting-IP') ?? 'unknown';
		if (!(await env.IMPORT_LIMIT.limit({ key })).success) return error('Too many imports. Try again in a minute.', 429);
		try {
			return await importFile(await request.text());
		} catch {
			return error('The host did not respond. Try another link.', 502);
		}
	},
};
