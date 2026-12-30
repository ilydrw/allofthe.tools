/*
 * Applies the saved theme before the page is drawn, so a visitor who chose black never sees a
 * white flash on the way in. This is the one script on the site that is not deferred, which is
 * why it is plain JavaScript in a file of its own: src/layouts/Base.astro loads it from <head>
 * ahead of everything else. The toggle itself is src/scripts/theme.ts, which shares the storage key.
 */
try {
	if (localStorage.getItem('theme') === 'dark') document.documentElement.dataset.theme = 'dark';
} catch {
	// Storage can be blocked. The page then stays white, which is the default anyway.
}
