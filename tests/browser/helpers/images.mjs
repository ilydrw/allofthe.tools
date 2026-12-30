import sharp from 'sharp';

/**
 * Makes the images the browser tests convert, and reads back what the converter produced.
 * sharp is an independent decoder: if it agrees a file is a 48 by 32 WebP with red on the left,
 * the converter wrote a real WebP.
 */

export const RED = [200, 30, 40];
export const BLUE = [20, 60, 200];
export const GREEN = [0, 160, 80];

/** RGBA pixels, each chosen by `paint(x, y)` which returns [r, g, b] or [r, g, b, a]. */
function pixels(width, height, paint) {
	const data = Buffer.alloc(width * height * 4);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const [r, g, b, a = 255] = paint(x, y);
			data.set([r, g, b, a], (y * width + x) * 4);
		}
	}
	return sharp(data, { raw: { width, height, channels: 4 } });
}

/** 48 by 32: red on the left half, blue on the right. */
const twoTone = () => pixels(48, 32, (x) => (x < 24 ? RED : BLUE));

/** A 24-bit BMP of the two-tone image, built by hand because sharp cannot write BMP. */
function twoToneBmp() {
	const width = 48;
	const height = 32;
	const header = Buffer.alloc(54);
	header.write('BM');
	header.writeUInt32LE(54 + width * height * 3, 2);
	header.writeUInt32LE(54, 10);
	header.writeUInt32LE(40, 14);
	header.writeInt32LE(width, 18);
	header.writeInt32LE(height, 22);
	header.writeUInt16LE(1, 26);
	header.writeUInt16LE(24, 28);
	header.writeUInt32LE(width * height * 3, 34);
	// Rows are stored bottom to top, pixels as blue, green, red. 48 pixels need no row padding.
	const body = Buffer.alloc(width * height * 3);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const [r, g, b] = x < 24 ? RED : BLUE;
			body.set([b, g, r], (y * width + x) * 3);
		}
	}
	return Buffer.concat([header, body]);
}

/** The same picture in every format the converter reads. */
export async function twoToneInEveryFormat() {
	return [
		{ name: 'two-tone.png', mimeType: 'image/png', buffer: await twoTone().png().toBuffer(), lossless: true },
		{ name: 'two-tone.jpg', mimeType: 'image/jpeg', buffer: await twoTone().jpeg({ quality: 95, chromaSubsampling: '4:4:4' }).toBuffer(), lossless: false },
		{ name: 'two-tone.webp', mimeType: 'image/webp', buffer: await twoTone().webp({ lossless: true }).toBuffer(), lossless: true },
		{ name: 'two-tone.avif', mimeType: 'image/avif', buffer: await twoTone().avif({ quality: 90, chromaSubsampling: '4:4:4' }).toBuffer(), lossless: false },
		{ name: 'two-tone.gif', mimeType: 'image/gif', buffer: await twoTone().gif().toBuffer(), lossless: false },
		{ name: 'two-tone.bmp', mimeType: 'image/bmp', buffer: twoToneBmp(), lossless: true },
	];
}

/** 40 by 40 PNG: the left half fully transparent, the right half green. */
export async function halfTransparentPng() {
	return { name: 'cutout.png', mimeType: 'image/png', buffer: await pixels(40, 40, (x) => (x < 20 ? [0, 0, 0, 0] : GREEN)).png().toBuffer() };
}

/**
 * A JPG stored 60 wide and 20 tall with red in its left third, marked "turn a quarter clockwise
 * to view" the way a phone marks a portrait photo. Viewed properly it is 20 wide and 60 tall
 * with the red at the top.
 */
export async function sidewaysJpg() {
	const buffer = await pixels(60, 20, (x) => (x < 20 ? RED : BLUE))
		.jpeg({ quality: 95, chromaSubsampling: '4:4:4' })
		.withMetadata({ orientation: 6 })
		.toBuffer();
	return { name: 'portrait.jpg', mimeType: 'image/jpeg', buffer };
}

/** 128 by 128 of random noise: the worst case for a lossy encoder, so quality changes its size a lot. */
export async function noisePng() {
	let seed = 12345;
	const next = () => {
		// A fixed sequence, so every run converts the same picture.
		seed = (seed * 1103515245 + 12345) & 0x7fffffff;
		return seed & 0xff;
	};
	return { name: 'noise.png', mimeType: 'image/png', buffer: await pixels(128, 128, () => [next(), next(), next()]).png().toBuffer() };
}

/** What a converted file really is: its format, its size, and a way to look at single pixels. */
export async function inspect(buffer) {
	const metadata = await sharp(buffer).metadata();
	const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
	return {
		// sharp reports AVIF as the container it lives in ("heif") with AV1 compression.
		format: metadata.format === 'heif' && metadata.compression === 'av1' ? 'avif' : metadata.format,
		width: info.width,
		height: info.height,
		pixel: (x, y) => [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)],
	};
}

/** Whether a pixel's colour is within `tolerance` of [r, g, b] on every channel. */
export function isNear(pixel, [r, g, b], tolerance) {
	return Math.abs(pixel[0] - r) <= tolerance && Math.abs(pixel[1] - g) <= tolerance && Math.abs(pixel[2] - b) <= tolerance;
}

/** The names of the files in a ZIP, read from its directory at the end of the archive. */
export function zipEntryNames(buffer) {
	const names = [];
	const signature = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
	for (let at = buffer.indexOf(signature); at !== -1; at = buffer.indexOf(signature, at + 4)) {
		const nameLength = buffer.readUInt16LE(at + 28);
		names.push(buffer.subarray(at + 46, at + 46 + nameLength).toString('utf8'));
	}
	return names;
}
