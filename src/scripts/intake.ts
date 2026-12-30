import { detect } from '../lib/detect.ts';
import { ConvertError } from '../lib/convert/errors.ts';

export async function inspectFile(file: File, media: boolean) {
	if (!file.size) throw new ConvertError('empty');
	const kind = detect(new Uint8Array(await file.slice(0, 4096).arrayBuffer()));
	if (!kind || (kind.family === 'image') === media) throw new ConvertError(media ? 'media' : 'unreadable');
	if (kind.label !== 'SVG') return { label: kind.label, source: file };
	// Image mode keeps scripts disabled. Never attach untrusted SVG markup to the document.
	const url = URL.createObjectURL(file.slice(0, file.size, kind.mime));
	try {
		const image = new Image();
		image.src = url;
		await image.decode();
		const canvas = document.createElement('canvas');
		const ratio = Math.min(1, 4096 / Math.max(image.naturalWidth, image.naturalHeight));
		canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
		canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new ConvertError('unreadable');
		ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
		const source = await new Promise<Blob>((resolve, reject) =>
			canvas.toBlob(blob => blob ? resolve(blob) : reject(new ConvertError('unreadable'))));
		return { label: kind.label, source };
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
			const name = new URL(field.value).pathname.split('/').pop() || 'import';
			add([new File([blob], name, { type: blob.type })]);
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
