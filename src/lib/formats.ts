/**
 * The image formats the site knows about. The conversion pages, the converter's options, the
 * file picker's filter and the copy on each page are all derived from this list.
 *
 * To add a format, add it here and teach src/lib/convert/engine.ts to read or write it.
 */

export type ImageFormatId = 'png' | 'jpeg' | 'webp' | 'avif' | 'gif' | 'bmp' | 'ico';

export interface ImageFormat {
	id: ImageFormatId;
	/** The name people use: "JPG", not "JPEG". */
	label: string;
	/** Used in page addresses such as /png-to-jpg. People search for "jpg". */
	slug: string;
	mime: string;
	/** Without the dot. The first one names converted files. */
	extensions: readonly [string, ...string[]];
	/** Current Chrome, Edge, Firefox and Safari can all open it. */
	input: boolean;
	/** The converter can write it. */
	output: boolean;
	/** Where the quality slider starts, or null when the format has no quality setting. */
	defaultQuality: number | null;
	/** Keeps transparent areas transparent. */
	transparency: boolean;
	/** One sentence on what the format is for, shown on its conversion pages. */
	summary: string;
}

export const imageFormats: readonly ImageFormat[] = [
	{
		id: 'png',
		label: 'PNG',
		slug: 'png',
		mime: 'image/png',
		extensions: ['png'],
		input: true,
		output: true,
		defaultQuality: null,
		transparency: true,
		summary: 'PNG keeps every pixel exactly and supports transparency, which makes its files larger than the other formats here.',
	},
	{
		id: 'jpeg',
		label: 'JPG',
		slug: 'jpg',
		mime: 'image/jpeg',
		extensions: ['jpg', 'jpeg'],
		input: true,
		output: true,
		defaultQuality: 85,
		transparency: false,
		summary: 'JPG opens on every device and in every app. It makes photos small by discarding detail, and it has no transparency.',
	},
	{
		id: 'webp',
		label: 'WebP',
		slug: 'webp',
		mime: 'image/webp',
		extensions: ['webp'],
		input: true,
		output: true,
		defaultQuality: 80,
		transparency: true,
		summary: 'WebP opens in every current browser and is usually much smaller than JPG or PNG at similar quality. It supports transparency.',
	},
	{
		id: 'avif',
		label: 'AVIF',
		slug: 'avif',
		mime: 'image/avif',
		extensions: ['avif'],
		input: true,
		output: true,
		// AVIF's scale runs lower than the others: 60 looks about as good as a JPG at 85.
		defaultQuality: 60,
		transparency: true,
		summary: 'AVIF makes the smallest files of the formats here and supports transparency, but older apps and devices cannot open it.',
	},
	{
		id: 'gif',
		label: 'GIF',
		slug: 'gif',
		mime: 'image/gif',
		extensions: ['gif'],
		input: true,
		output: false,
		defaultQuality: null,
		transparency: true,
		summary: 'GIF is limited to 256 colours and is mostly used for short animations.',
	},
	{
		id: 'bmp',
		label: 'BMP',
		slug: 'bmp',
		mime: 'image/bmp',
		extensions: ['bmp'],
		input: true,
		output: false,
		defaultQuality: null,
		transparency: false,
		summary: 'BMP stores pixels without compressing them, so its files are very large.',
	},
	{
		id: 'ico', label: 'ICO', slug: 'ico', mime: 'image/x-icon', extensions: ['ico'],
		input: false, output: true, defaultQuality: null, transparency: true,
		summary: 'ICO stores seven icon sizes from 16 to 256 pixels for Windows and browser favicons.',
	},
];

export const inputFormats: readonly ImageFormat[] = imageFormats.filter((format) => format.input);
export const outputFormats: readonly ImageFormat[] = imageFormats.filter((format) => format.output);

/** For values that arrive as text: a select's value, an attribute, a message from a worker. */
export function findOutputFormat(id: unknown): ImageFormat | undefined {
	return outputFormats.find((format) => format.id === id);
}

/** What the file picker offers by default. People can still choose or drop anything. */
export const inputAccept: string = inputFormats.flatMap((format) => [format.mime, ...format.extensions.map((extension) => `.${extension}`)]).join(',');
