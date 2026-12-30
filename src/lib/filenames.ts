/** "holiday.photo.PNG" converted to webp is "holiday.photo.webp". */
export function convertedName(originalName: string, extension: string): string {
	const dot = originalName.lastIndexOf('.');
	// A dot at position 0 is a hidden file's name, not an extension.
	const base = dot > 0 ? originalName.slice(0, dot) : originalName;
	return `${base || 'image'}.${extension}`;
}

/**
 * Makes names safe to put in one folder: the second "a.webp" becomes "a (2).webp".
 * photo.png and photo.jpg both convert to photo.webp, and a ZIP with two entries of the same
 * name loses one of them when it is unpacked. Compared without case, as Windows and macOS do.
 */
export function uniqueNames(names: readonly string[]): string[] {
	const taken = new Set<string>();
	return names.map((name) => {
		let candidate = name;
		const dot = name.lastIndexOf('.');
		const base = dot > 0 ? name.slice(0, dot) : name;
		const extension = dot > 0 ? name.slice(dot) : '';
		for (let copy = 2; taken.has(candidate.toLowerCase()); copy++) {
			candidate = `${base} (${copy})${extension}`;
		}
		taken.add(candidate.toLowerCase());
		return candidate;
	});
}

/** "812 KB", "2.4 MB". Binary units, which is what Windows shows. */
export function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	const units = ['KB', 'MB', 'GB'];
	let value = bytes / 1024;
	let unit = 0;
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024;
		unit++;
	}
	// One decimal only where it says something: "2.4 MB" but "812 KB".
	return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

/** "87% smaller", "12% larger". How a converted file compares with its original. */
export function describeSizeChange(originalBytes: number, convertedBytes: number): string {
	if (originalBytes <= 0) return '';
	const percent = Math.round((1 - convertedBytes / originalBytes) * 100);
	if (percent > 0) return `${percent}% smaller`;
	if (percent < 0) return `${-percent}% larger`;
	return 'same size';
}
