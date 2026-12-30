import type { ImageFormatId } from './formats.ts';

/**
 * A file's real format, read from its first bytes. File names and the type the browser reports
 * both come from the extension, which is wrong often enough (a PNG saved as .jpg) to matter.
 *
 * HEIC and TIFF are recognised only so the converter can say why it could not open them.
 */
export type SniffedFormat = ImageFormatId | 'heic' | 'tiff';

/** How many leading bytes sniffImageFormat needs to see. */
export const SNIFF_BYTES = 64;

const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis']);
const AVIF_BRANDS = new Set(['avif', 'avis']);

export function sniffImageFormat(bytes: Uint8Array): SniffedFormat | null {
	if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
	if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpeg';
	if (hasText(bytes, 0, 'GIF87a') || hasText(bytes, 0, 'GIF89a')) return 'gif';
	if (hasText(bytes, 0, 'RIFF') && hasText(bytes, 8, 'WEBP')) return 'webp';
	// "BM" alone would match a lot of text files. The four reserved bytes after the size are always zero.
	if (hasText(bytes, 0, 'BM') && bytes.length >= 10 && bytes.subarray(6, 10).every((byte) => byte === 0)) return 'bmp';
	if (startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) || startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a])) return 'tiff';
	if (hasText(bytes, 4, 'ftyp')) return sniffIsoMedia(bytes);
	return null;
}

/**
 * AVIF and HEIC share a container. Its first box lists "brands": the main one at byte 8, then
 * compatible ones from byte 16. An AVIF may name a generic main brand and list "avif" only as
 * compatible, so every brand is checked, AVIF first.
 */
function sniffIsoMedia(bytes: Uint8Array): SniffedFormat | null {
	const boxSize = ((bytes[0] ?? 0) << 24) | ((bytes[1] ?? 0) << 16) | ((bytes[2] ?? 0) << 8) | (bytes[3] ?? 0);
	const end = Math.min(bytes.length, boxSize > 0 ? boxSize : bytes.length);
	const brands: string[] = [];
	for (let offset = 8; offset + 4 <= end; offset += 4) {
		// Bytes 12 to 15 are a version number, not a brand.
		if (offset === 12) continue;
		brands.push(String.fromCharCode(...bytes.subarray(offset, offset + 4)));
	}
	if (brands.some((brand) => AVIF_BRANDS.has(brand))) return 'avif';
	if (brands.some((brand) => HEIC_BRANDS.has(brand))) return 'heic';
	return null;
}

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
	return signature.every((byte, index) => bytes[index] === byte);
}

function hasText(bytes: Uint8Array, offset: number, text: string): boolean {
	for (let index = 0; index < text.length; index++) {
		if (bytes[offset + index] !== text.charCodeAt(index)) return false;
	}
	return true;
}
