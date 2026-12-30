/**
 * The switch in the header that turns the site black with white text, and back. White is the
 * default for every new visitor, whatever their device is set to. The choice is remembered on
 * the device and applied on later visits by src/scripts/theme-boot.js, before anything is drawn.
 *
 * The theme is the `data-theme` attribute on <html>. src/styles/global.css does the rest.
 */

/** theme-boot.js reads the same key. */
const STORAGE_KEY = 'theme';

export function mountThemeSwitch(control: HTMLButtonElement): void {
	const root = document.documentElement;
	const browserColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
	const isDark = (): boolean => root.dataset.theme === 'dark';

	/** Brings what the switch reports, and the browser's own toolbar, in line with the theme. */
	function show(): void {
		control.setAttribute('aria-checked', String(isDark()));
		if (browserColor) browserColor.content = isDark() ? '#000000' : '#ffffff';
	}

	control.addEventListener('click', () => {
		if (isDark()) delete root.dataset.theme;
		else root.dataset.theme = 'dark';
		try {
			localStorage.setItem(STORAGE_KEY, isDark() ? 'dark' : 'light');
		} catch {
			// Storage can be blocked. The choice then lasts until the page is left.
		}
		show();
	});

	show();
}
