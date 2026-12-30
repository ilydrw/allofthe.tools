import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SNIFF_BYTES, sniffImageFormat } from '../../src/lib/sniff.ts';

/** Builds a file header from strings and byte values. */
function bytes(...parts: (string | number[])[]): Uint8Array {
	const all = parts.flatMap((part) => (typeof part === 'string' ? [...part].map((character) => character.charCodeAt(0)) : part));
	return Uint8Array.from(all);
}

/** The first box of an AVIF, HEIC or MP4 file. */
function ftyp(majorBrand: string, compatibleBrands: string[], declaredSize?: number): Uint8Array {
	const size = declaredSize ?? 16 + compatibleBrands.length * 4;
	return bytes([0, 0, 0, size], 'ftyp', majorBrand, [0, 0, 0, 0], ...compatibleBrands);
}

test('recognises each format the converter reads', () => {
	assert.equal(sniffImageFormat(bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a], 'rest')), 'png');
	assert.equal(sniffImageFormat(bytes([0xff, 0xd8, 0xff, 0xe0], 'JFIF')), 'jpeg');
	assert.equal(sniffImageFormat(bytes('GIF89a', [1, 0, 1, 0])), 'gif');
	assert.equal(sniffImageFormat(bytes('GIF87a', [1, 0, 1, 0])), 'gif');
	assert.equal(sniffImageFormat(bytes('RIFF', [0x24, 0, 0, 0], 'WEBPVP8 ')), 'webp');
	assert.equal(sniffImageFormat(bytes('BM', [0x46, 0, 0, 0], [0, 0, 0, 0], [0x36, 0, 0, 0])), 'bmp');
	assert.equal(sniffImageFormat(ftyp('avif', ['mif1', 'miaf'])), 'avif');
});

test('finds AVIF among the compatible brands when the main brand is generic', () => {
	assert.equal(sniffImageFormat(ftyp('mif1', ['avif', 'miaf'])), 'avif');
	assert.equal(sniffImageFormat(ftyp('avis', ['msf1'])), 'avif');
});

test('recognises HEIC and TIFF so the converter can name them', () => {
	assert.equal(sniffImageFormat(ftyp('heic', ['mif1', 'heic'])), 'heic');
	assert.equal(sniffImageFormat(ftyp('mif1', ['heix'])), 'heic');
	assert.equal(sniffImageFormat(bytes('II', [0x2a, 0x00, 8, 0, 0, 0])), 'tiff');
	assert.equal(sniffImageFormat(bytes('MM', [0x00, 0x2a, 0, 0, 0, 8])), 'tiff');
});

test('does not mistake other files for images', () => {
	assert.equal(sniffImageFormat(bytes('RIFF', [0x24, 0, 0, 0], 'WAVEfmt ')), null, 'a WAV shares WebP\'s container');
	assert.equal(sniffImageFormat(ftyp('isom', ['iso2', 'mp41'])), null, 'an MP4 shares AVIF\'s container');
	assert.equal(sniffImageFormat(ftyp('mif1', ['miaf'])), null, 'a generic brand alone says nothing');
	assert.equal(sniffImageFormat(bytes('BMW drivers, a study')), null, 'text that starts with BM');
	assert.equal(sniffImageFormat(bytes('<svg xmlns="http://www.w3.org/2000/svg"/>')), null);
	assert.equal(sniffImageFormat(bytes('%PDF-1.7')), null);
});

test('ignores brand-like bytes that lie outside the first box', () => {
	const mp4ThenNoise = bytes([0, 0, 0, 16], 'ftyp', 'isom', [0, 0, 0, 0], 'avif', 'heic');
	assert.equal(sniffImageFormat(mp4ThenNoise), null);
});

test('copes with files shorter than any signature', () => {
	assert.equal(sniffImageFormat(new Uint8Array(0)), null);
	assert.equal(sniffImageFormat(bytes('B')), null);
	assert.equal(sniffImageFormat(bytes('BM')), null);
	assert.equal(sniffImageFormat(bytes([0xff, 0xd8])), null);
	assert.equal(sniffImageFormat(bytes([0, 0, 0, 0x1c], 'ftyp')), null);
});

test('reads enough of the file to see a typical brand list', () => {
	const longest = ftyp('mif1', ['miaf', 'MA1B', 'MA1A', 'msf1', 'iso8', 'avif']);
	assert.ok(longest.length <= SNIFF_BYTES);
	assert.equal(sniffImageFormat(longest), 'avif');
});
