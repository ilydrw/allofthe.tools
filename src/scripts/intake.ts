import { detect } from '../lib/detect.ts';
import { ConvertError } from '../lib/convert/errors.ts';

/** The longest side an SVG is drawn at. A canvas this size already holds 256 MB of pixels. */
const SVG_MAX_SIDE = 8192;
/** For an SVG that states no size of its own. */
const SVG_FALLBACK_SIDE = 1024;

export async function inspectFile(file: File, media: boolean) {
	if (!file.size) throw new ConvertError('empty');
	const kind = detect(new Uint8Array(await file.slice(0, 4096).arrayBuffer()));
	if (!kind || (kind.family === 'image') === media) throw new ConvertError(media ? 'media' : 'unreadable');
	if (kind.label !== 'SVG') return { label: kind.label, source: file, svg: false };
	// Drawn again at the size asked for when it is converted. Here it only has to prove it opens.
	await drawSvg(file, {});
	return { label: kind.label, source: file, svg: true };
}

/**
 * Draws an SVG as a PNG. An SVG has no pixels of its own, so it is drawn at the size that was
 * asked for instead of being enlarged afterwards, which is what keeps a small icon sharp.
 *
 * `width` is the width to draw at; `fit` is a square to fill instead. With neither it is drawn at
 * the size the file states.
 */
export async function drawSvg(file: Blob, { width, fit }: { width?: number; fit?: number }): Promise<Blob> {
	// As an image, an SVG runs no scripts and loads nothing. Never attach untrusted SVG markup to the document.
	const url = URL.createObjectURL(file.slice(0, file.size, 'image/svg+xml'));
	try {
		const image = new Image();
		image.src = url;
		try {
			await image.decode();
		} catch {
			throw new ConvertError('unreadable');
		}
		const ownWidth = image.naturalWidth || SVG_FALLBACK_SIDE;
		const ownHeight = image.naturalHeight || SVG_FALLBACK_SIDE;
		const wanted = fit ? fit / Math.max(ownWidth, ownHeight) : width ? width / ownWidth : 1;
		const ratio = Math.min(wanted, SVG_MAX_SIDE / Math.max(ownWidth, ownHeight));
		const canvas = document.createElement('canvas');
		canvas.width = Math.max(1, Math.round(ownWidth * ratio));
		canvas.height = Math.max(1, Math.round(ownHeight * ratio));
		const context = canvas.getContext('2d');
		if (!context) throw new ConvertError('too-large');
		context.drawImage(image, 0, 0, canvas.width, canvas.height);
		return await new Promise<Blob>((resolve, reject) =>
			canvas.toBlob(blob => blob ? resolve(blob) : reject(new ConvertError('too-large'))));
	} finally {
		URL.revokeObjectURL(url);
	}
}

export function mountImport(form: HTMLFormElement, status: HTMLElement, add: (files: File[]) => void) {
	const field = form.querySelector('input');
	const button = form.querySelector('button');
	if (!field || !button) throw new Error('Missing link controls');
	form.addEventListener('submit', async event => {
		event.preventDefault();
		if (button.disabled) return;
		button.disabled = field.disabled = true;
		status.textContent = 'Fetching file…';
		try {
			const response = await fetch('/api/import', {
				method: 'POST', body: field.value, headers: { 'Content-Type': 'text/plain' },
				signal: AbortSignal.timeout(35000),
			});
			if (!response.ok) {
				status.textContent = response.headers.get('content-type')?.startsWith('text/plain')
					? (await response.text()).slice(0, 160) : 'Import failed. Check the link or choose a local file.';
				return;
			}
			const blob = await response.blob();
			add([new File([blob], importedName(field.value), { type: blob.type })]);
			field.value = '';
			status.textContent = '';
			form.closest('details')?.removeAttribute('open');
		} catch {
			status.textContent = 'Import failed. Check the link or choose a local file.';
		} finally {
			button.disabled = field.disabled = false;
		}
	});
}

/** The last part of the link's path, as the name of the file: "/a/My%20photo.png" is "My photo.png". */
export function importedName(link: string): string {
	const last = new URL(link).pathname.split('/').pop() ?? '';
	try {
		return decodeURIComponent(last).replace(/[\\/\0]/g, '_') || 'import';
	} catch {
		return last || 'import';
	}
}
