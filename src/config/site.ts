export const site = { name: 'AllOfThe.Tools' };

export const services = [
	{ id: 'image', name: 'Image', hint: 'PNG, JPG, WebP, AVIF, ICO', icon: 'M3 4h18v16H3z M3 17l6-6 4 4 3-3 5 5 M15 8h2v2h-2z' },
	{ id: 'audio', name: 'Audio', hint: 'MP3, WAV, M4A, Ogg', icon: 'M2 10v4 M6 6v12 M10 2v20 M14 8v8 M18 5v14 M22 10v4' },
	{ id: 'video', name: 'Video', hint: 'MP4, WebM, MOV, MKV', icon: 'M2 5h20v14H2z M10 9l5 3-5 3z' },
	{ id: 'svg', name: 'SVG', hint: 'Trace images into vector paths', icon: 'M3 18Q3 7 10 6 M14 6q7 1 7 12 M10 4h4v4h-4z M2 18h3v3H2z M19 18h3v3h-3z M3 6h7 M14 6h7' },
] as const;
export type Service = typeof services[number]['id'];
