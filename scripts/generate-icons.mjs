import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';

/**
 * Builds every logo file from the two drawings in src/assets/brand, so the mark is drawn once:
 *
 *   public/favicon.svg            the mark in white on a black tile
 *   public/apple-touch-icon.png   the same, for phone home screens
 *   public/brand/mark.svg         the mark alone, in black
 *   public/brand/logo.svg         the mark and the name, in black
 *   public/brand/logo-white.svg   the same in white, for dark backgrounds
 *
 * Run `npm run icons` after changing either drawing and commit the results.
 */

const source = (name) => resolve('src/assets/brand', name);

/** The shapes inside an SVG file, and the width and height of its viewBox. */
async function readDrawing(name) {
	const svg = await readFile(source(name), 'utf8');
	const viewBox = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
	const shapes = svg.match(/<svg[^>]*>([\s\S]*)<\/svg>/);
	if (!viewBox || !shapes) throw new Error(`${name} is not an SVG this script can read.`);
	return { shapes: shapes[1].trim(), width: Number(viewBox[1]), height: Number(viewBox[2]) };
}

const mark = await readDrawing('mark.svg');
const wordmark = await readDrawing('wordmark.svg');
if (mark.width !== 32 || mark.height !== 32) throw new Error('The layouts below assume mark.svg is drawn on a 32 by 32 grid.');

const svg = (width, height, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${body}</svg>\n`;

// The mark at 80% of the tile is as large as it can go with both ends of the wrench clear of the
// tile's rounded corners. Smaller, and the handle is too thin to read in a browser tab at 16 pixels.
const favicon = svg(32, 32, `<rect width="32" height="32" rx="6"/><g fill="#fff" transform="translate(16 16) scale(0.8) translate(-16 -16)">${mark.shapes}</g>`);

/**
 * The name sits beside the mark at two thirds of its height, centred on it. The outlines in
 * wordmark.svg end at the baseline, so centring the box centres the letters.
 */
function lockup(color) {
	const nameHeight = 16.5;
	const scale = nameHeight / wordmark.height;
	const nameLeft = 37;
	const width = Math.ceil(nameLeft + wordmark.width * scale);
	const name = `<g transform="translate(${nameLeft} ${(32 - nameHeight) / 2}) scale(${scale.toFixed(5)})">${wordmark.shapes}</g>`;
	return svg(width, 32, `<g fill="${color}">${mark.shapes}${name}</g>`);
}

await mkdir('public/brand', { recursive: true });
await writeFile('public/favicon.svg', favicon);
await writeFile('public/brand/mark.svg', svg(32, 32, `<g fill="#000">${mark.shapes}</g>`));
await writeFile('public/brand/logo.svg', lockup('#000'));
await writeFile('public/brand/logo-white.svg', lockup('#fff'));

// Phones round the corners themselves, so the tile's own corners are filled in with black.
await sharp(Buffer.from(favicon), { density: 600 }).resize(180, 180).flatten({ background: '#000' }).png().toFile('public/apple-touch-icon.png');

console.log('Wrote the favicon, the touch icon and public/brand.');
