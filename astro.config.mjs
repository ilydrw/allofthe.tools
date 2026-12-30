// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// The AVIF encoder uses several threads only on pages the browser treats as "cross-origin
// isolated", which takes these two headers. Production sends them from public/_headers. The dev
// and preview servers send them from here, so that what is tested locally is what ships.
const isolation = {
	'Cross-Origin-Opener-Policy': 'same-origin',
	'Cross-Origin-Embedder-Policy': 'require-corp',
};

// https://astro.build/config
export default defineConfig({
	site: 'https://allofthe.tools',
	// Pages are emitted as png-to-jpg.html, so Cloudflare serves /png-to-jpg itself instead of
	// redirecting it to an address with a trailing slash.
	trailingSlash: 'never',
	build: {
		format: 'file',
		// Stylesheets stay in files: the Content-Security-Policy in public/_headers allows no inline styles.
		inlineStylesheets: 'never',
	},
	integrations: [sitemap()],
	server: { headers: isolation },
	vite: {
		// Small files imported by address stay files. Inlined as data: addresses, the theme script
		// would be refused by the Content-Security-Policy.
		build: { assetsInlineLimit: 0 },
		// The conversion worker loads each codec on first use, which only module workers can do.
		worker: { format: 'es' },
		// Pre-bundling would move the codecs away from the .wasm files they load by relative address.
		optimizeDeps: { exclude: ['@jsquash/avif', '@jsquash/webp'] },
	},
});
