import { findOutputFormat, type ImageFormat } from '../formats.ts';
import { SNIFF_BYTES, sniffImageFormat, type SniffedFormat } from '../sniff.ts';
import { ConvertError } from './errors.ts';
import type { ConvertedFile, ConvertOptions } from './protocol.ts';

/**
 * Converts one image. Runs inside a worker: decoding and encoding a large photo takes long
 * enough to freeze the page if it ran there.
 *
 * The browser's own decoder opens the file. PNG and JPG are written by the browser too; WebP
 * and AVIF are written by WebAssembly codecs, because Safari cannot write WebP and no browser
 * can write AVIF. The codecs are loaded on first use, so nobody downloads the AVIF encoder
 * (3.5 MB) to make a PNG.
 */

/** Chrome's limit on a canvas's area, the highest of any browser. Nothing larger can be drawn anywhere. */
const MAX_PIXELS = 268_435_456;

export async function convertImage(file: Blob, options: ConvertOptions): Promise<ConvertedFile> {
	const target = findOutputFormat(options.target);
	if (file.size === 0) throw new ConvertError('empty');

	const source = sniffImageFormat(new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer()));
	const bitmap = await decode(file, source);
	try {
		if (options.target === 'svg') {
			const { trace } = await import('./trace.ts');
			return { blob: await trace(bitmap, options.precision ?? 5, options.detail ?? 3) };
		}
		if (!target) throw new ConvertError('encode-failed');
		if (target.id === 'ico') {
			const { icon } = await import('./icon.ts');
			return { blob: await icon(bitmap) };
		}
		const width = Math.min(options.maxWidth || bitmap.width, bitmap.width);
		const height = Math.max(1, Math.round(width * bitmap.height / bitmap.width));
		if (width * height > MAX_PIXELS) throw new ConvertError('too-large');
		const blob = await encode(bitmap, target, clampQuality(options.quality, target), width, height);
		return { blob, width, height };
	} finally {
		// A decoded photo is four bytes a pixel. Waiting for garbage collection would keep
		// several of them alive across a batch.
		bitmap.close();
	}
}

async function decode(file: Blob, source: SniffedFormat | null): Promise<ImageBitmap> {
	try {
		// 'from-image' applies the rotation a camera recorded, so a portrait photo stays portrait.
		return await createImageBitmap(file, { imageOrientation: 'from-image' });
	} catch {
		// Safari opens HEIC and TIFF, so they are always attempted. Elsewhere, say which it was.
		throw new ConvertError(source === 'heic' || source === 'tiff' ? source : 'unreadable');
	}
}

async function encode(bitmap: ImageBitmap, target: ImageFormat, quality: number, width: number, height: number): Promise<Blob> {
	let canvas: OffscreenCanvas;
	let context: OffscreenCanvasRenderingContext2D | null;
	try {
		canvas = new OffscreenCanvas(width, height);
		context = canvas.getContext('2d');
	} catch {
		throw new ConvertError('too-large');
	}
	// Browsers with a lower limit than MAX_PIXELS refuse here instead of throwing.
	if (!context) throw new ConvertError('too-large');

	if (!target.transparency) {
		// Without this, transparent pixels come out black in a JPG.
		context.fillStyle = '#ffffff';
		context.fillRect(0, 0, width, height);
	}
	context.drawImage(bitmap, 0, 0, width, height);

	try {
		switch (target.id) {
			case 'png':
			case 'jpeg': {
				const blob = await canvas.convertToBlob({ type: target.mime, quality: quality / 100 });
				// A browser that cannot write the requested type quietly writes a PNG instead.
				if (blob.type !== target.mime || blob.size === 0) throw new ConvertError('encode-failed');
				return blob;
			}
			case 'webp': {
				const { default: encodeWebp } = await import('@jsquash/webp/encode.js');
				const encoded = await encodeWebp(context.getImageData(0, 0, width, height), { quality });
				return new Blob([encoded], { type: target.mime });
			}
			case 'avif': {
				const { default: encodeAvif } = await import('@jsquash/avif/encode.js');
				const encoded = await encodeAvif(context.getImageData(0, 0, width, height), { quality });
				return new Blob([encoded], { type: target.mime });
			}
			default:
				throw new ConvertError('encode-failed');
		}
	} catch (error) {
		if (error instanceof ConvertError) throw error;
		throw new ConvertError('encode-failed');
	}
}

function clampQuality(quality: number, target: ImageFormat): number {
	if (!Number.isFinite(quality)) return target.defaultQuality ?? 100;
	return Math.min(100, Math.max(1, Math.round(quality)));
}
