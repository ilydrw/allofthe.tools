// ICO uses little-endian directory entries followed by the individual PNG payloads.
export async function icon(bitmap: ImageBitmap): Promise<Blob> {
	const sizes = [16, 24, 32, 48, 64, 128, 256];
	const directory = new DataView(new ArrayBuffer(6 + 16 * sizes.length));
	directory.setUint16(2, 1, true);
	directory.setUint16(4, sizes.length, true);
	const frames: Blob[] = [];
	let offset = directory.byteLength;
	for (const size of sizes) {
		const canvas = new OffscreenCanvas(size, size);
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new Error('Cannot create icon canvas');
		const ratio = size / Math.max(bitmap.width, bitmap.height);
		const w = Math.max(1, Math.round(bitmap.width * ratio));
		const h = Math.max(1, Math.round(bitmap.height * ratio));
		ctx.imageSmoothingQuality = 'high';
		ctx.drawImage(bitmap, Math.floor((size-w)/2), Math.floor((size-h)/2), w, h);
		const png = await canvas.convertToBlob({ type: 'image/png' });
		const entry = 6 + 16 * frames.length;
		// A zero dimension denotes 256 pixels.
		directory.setUint8(entry, size % 256);
		directory.setUint8(entry + 1, size % 256);
		directory.setUint16(entry + 4, 1, true);
		directory.setUint16(entry + 6, 32, true);
		directory.setUint32(entry + 8, png.size, true);
		directory.setUint32(entry + 12, offset, true);
		offset += png.size;
		frames.push(png);
	}
	return new Blob([directory, ...frames], { type: 'image/x-icon' });
}
