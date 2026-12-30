/** Facts the site states about itself. Its address is `site` in astro.config.mjs. */
export const site = {
	name: 'AllOfThe.Tools',
	/** Tools the home page shows as outlines. Remove one from here when it ships. */
	planned: ['Audio converter', 'Video converter', 'Photo to SVG', 'Import from a link'],
} as const;
