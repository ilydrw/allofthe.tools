import init, { to_svg } from 'vtracer-wasm';
import wasm from 'vtracer-wasm/vtracer.wasm?url';
import { ConvertError } from './errors.ts';

export async function trace(bitmap: ImageBitmap, precision: number, detail: number) {
	await init({ module_or_path: wasm });
	// Bound the clustering workspace for camera photos.
	const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
	const width = Math.max(1, Math.round(bitmap.width * scale));
	const height = Math.max(1, Math.round(bitmap.height * scale));
	const ctx = new OffscreenCanvas(width, height).getContext('2d');
	if (!ctx) throw new ConvertError('too-large');
	ctx.drawImage(bitmap, 0, 0, width, height);
	const pixels = ctx.getImageData(0, 0, width, height).data;
	const svg = to_svg(new Uint8Array(pixels.buffer), width, height, {
		binary: false, mode: 'spline', hierarchical: 'stacked',
		cornerThreshold: Math.PI / 3, lengthThreshold: 4, maxIterations: 10,
		spliceThreshold: Math.PI / 4, filterSpeckle: (6 - detail) ** 2,
		colorPrecision: precision, layerDifference: 16, pathPrecision: 2,
	});
	if (!svg.includes('<path')) throw new ConvertError('trace');
	return new Blob([svg.replace('<svg ', `<svg viewBox="0 0 ${width} ${height}" `)], { type: 'image/svg+xml' });
}
