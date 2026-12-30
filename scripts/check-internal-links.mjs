import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';

/**
 * Fails when a built page links to an address the site does not have. The conversion pages and
 * the links between them all come from one list (src/lib/conversions.ts), so a mistake there
 * breaks many links at once. Run after `npm run build`.
 */

const root = resolve('dist');

async function htmlFiles(directory) {
	const found = [];
	for (const entry of await readdir(directory, { withFileTypes: true })) {
		const path = join(directory, entry.name);
		if (entry.isDirectory()) found.push(...(await htmlFiles(path)));
		else if (entry.name.endsWith('.html')) found.push(path);
	}
	return found;
}

async function exists(path) {
	try {
		return (await stat(path)).isFile();
	} catch {
		return false;
	}
}

const pages = await htmlFiles(root);
const missing = new Map();
const redirecting = new Map();
const note = (map, href, page) => map.set(href, (map.get(href) ?? new Set()).add(page));

for (const file of pages) {
	const page = `/${relative(root, file).replaceAll('\\', '/')}`;
	const html = await readFile(file, 'utf8');
	for (const [, href] of html.matchAll(/\bhref=["']([^"']+)["']/g)) {
		// Only links within the site. Build files under /_astro/ are named by the bundler.
		if (!href.startsWith('/') || href.startsWith('//') || href.startsWith('/_astro/')) continue;
		const path = href.split('#')[0].split('?')[0];
		if (path === '/') continue;

		// Cloudflare redirects /page.html and /page/ to /page. A link should not cost a redirect.
		if (path.endsWith('.html') || path.endsWith('/')) note(redirecting, path, page);

		const target = path.replace(/^\//, '').replace(/\/$/, '');
		const candidates = [resolve(root, target), resolve(root, `${target}.html`), resolve(root, target, 'index.html')];
		const found = (await Promise.all(candidates.map(exists))).some(Boolean);
		if (!found) note(missing, path, page);
	}
}

function report(heading, links) {
	if (links.size === 0) return false;
	console.error(heading);
	for (const [href, sources] of links) console.error(`  ${href} ← ${[...sources].slice(0, 5).join(', ')}`);
	return true;
}

const broken = report('Broken internal links:', missing);
const indirect = report('Internal links that redirect (drop the .html or the trailing slash):', redirecting);
if (broken || indirect) process.exit(1);

console.log(`Checked ${pages.length} pages: internal links resolve.`);
