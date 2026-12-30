import { canConvertImages, createBrowserWorker } from '../lib/convert/browser-worker.ts';
import { ConvertError, describeError } from '../lib/convert/errors.ts';
import { ConverterPool, poolSize } from '../lib/convert/pool.ts';
import type { ConvertOptions } from '../lib/convert/protocol.ts';
import { convertedName, describeSizeChange, formatBytes, uniqueNames } from '../lib/filenames.ts';
import { findOutputFormat, type ImageFormat } from '../lib/formats.ts';

/**
 * The converter on the page: the list of files, the options, and the buttons. The markup is
 * src/components/Converter.astro; the conversion itself is src/lib/convert.
 */

type Status = 'ready' | 'waiting' | 'converting' | 'done' | 'failed';

interface Converted {
	blob: Blob;
	name: string;
	/** An address for the blob that a link can download from. Lives until the row is reset or removed. */
	url: string;
}

interface Item {
	file: File;
	status: Status;
	/** The pool's id for this file's conversion while one is waiting or running. */
	job: number | null;
	converted: Converted | null;
	error: string | null;
	row: HTMLElement;
	detail: HTMLElement;
	download: HTMLAnchorElement;
}

/** How long a saved file's address is kept after the click. Releasing it at once cancels the download in some browsers. */
const DOWNLOAD_GRACE_MS = 60_000;

export function mountConverter(root: HTMLElement): void {
	const drop = need<HTMLElement>(root, '[data-drop]');
	const pick = need<HTMLButtonElement>(root, '[data-pick]');
	const input = need<HTMLInputElement>(root, '[data-input]');
	const targetSelect = need<HTMLSelectElement>(root, '[data-target]');
	const qualityField = need<HTMLElement>(root, '[data-quality-field]');
	const quality = need<HTMLInputElement>(root, '[data-quality]');
	const qualityValue = need<HTMLOutputElement>(root, '[data-quality-value]');
	const list = need<HTMLElement>(root, '[data-list]');
	const convert = need<HTMLButtonElement>(root, '[data-convert]');
	const downloadAll = need<HTMLButtonElement>(root, '[data-download-all]');
	const clear = need<HTMLButtonElement>(root, '[data-clear]');
	const summary = need<HTMLElement>(root, '[data-summary]');
	const rowTemplate = need<HTMLTemplateElement>(root, '[data-row]');

	if (!canConvertImages()) {
		need<HTMLElement>(root, '[data-unsupported]').hidden = false;
		for (const control of [pick, targetSelect, quality]) control.disabled = true;
		return;
	}

	const items: Item[] = [];
	// Started with the first conversion, so a visitor who only reads the page starts no workers.
	let pool: ConverterPool | null = null;

	function target(): ImageFormat {
		const format = findOutputFormat(targetSelect.value);
		if (!format) throw new Error(`The converter cannot write "${targetSelect.value}".`);
		return format;
	}

	/** Shows the quality control only for formats that have one. */
	function showQuality(useDefault: boolean): void {
		const { defaultQuality } = target();
		qualityField.hidden = defaultQuality === null;
		if (useDefault && defaultQuality !== null) quality.value = String(defaultQuality);
		qualityValue.textContent = quality.value;
	}

	function addFiles(files: Iterable<File>): void {
		for (const file of files) {
			const fragment = rowTemplate.content.cloneNode(true) as DocumentFragment;
			const item: Item = {
				file,
				status: 'ready',
				job: null,
				converted: null,
				error: null,
				row: need<HTMLElement>(fragment, '.row'),
				detail: need<HTMLElement>(fragment, '[data-detail]'),
				download: need<HTMLAnchorElement>(fragment, '[data-download]'),
			};
			const name = need<HTMLElement>(fragment, '[data-name]');
			name.textContent = file.name;
			// The name is cut short when it does not fit. The tooltip has all of it.
			name.title = file.name;
			const remove = need<HTMLButtonElement>(fragment, '[data-remove]');
			remove.setAttribute('aria-label', `Remove ${file.name}`);
			remove.addEventListener('click', () => removeItem(item));
			items.push(item);
			showItem(item);
			list.append(fragment);
		}
		showSummary();
	}

	function showItem(item: Item): void {
		const size = formatBytes(item.file.size);
		item.row.dataset.status = item.status;
		item.download.hidden = item.converted === null;
		if (item.converted) {
			item.download.href = item.converted.url;
			item.download.download = item.converted.name;
			item.download.setAttribute('aria-label', `Download ${item.converted.name}`);
			const change = describeSizeChange(item.file.size, item.converted.blob.size);
			item.detail.textContent = `${size} to ${formatBytes(item.converted.blob.size)}${change ? `, ${change}` : ''}`;
		} else if (item.status === 'failed') {
			item.detail.textContent = item.error;
		} else if (item.status === 'ready') {
			item.detail.textContent = size;
		} else {
			item.detail.textContent = `${size}, ${item.status}`;
		}
	}

	function showSummary(): void {
		const count = (...statuses: Status[]): number => items.filter((item) => statuses.includes(item.status)).length;
		const toConvert = count('ready', 'failed');
		const working = count('waiting', 'converting');
		const done = count('done');
		const failed = count('failed');

		convert.disabled = toConvert === 0;
		convert.textContent = toConvert === 0 ? 'Convert' : `Convert ${toConvert} ${toConvert === 1 ? 'file' : 'files'}`;
		// One finished file has its own Download button. A ZIP is for several.
		downloadAll.hidden = done < 2;
		clear.hidden = items.length === 0;

		if (working > 0) {
			summary.textContent = `${done + failed} of ${done + failed + working} finished`;
		} else if (done + failed > 0) {
			summary.textContent = failed > 0 ? `${done} converted, ${failed} failed` : `${done} converted`;
		} else {
			summary.textContent = '';
		}
	}

	function start(): void {
		pool ??= new ConverterPool(createBrowserWorker, poolSize(navigator.hardwareConcurrency));
		const format = target();
		const options: ConvertOptions = { target: format.id, quality: Number(quality.value) };
		for (const item of items) {
			if (item.status === 'ready' || item.status === 'failed') startItem(pool, item, format, options);
		}
		showSummary();
	}

	function startItem(workers: ConverterPool, item: Item, format: ImageFormat, options: ConvertOptions): void {
		item.status = 'waiting';
		item.error = null;
		const job = workers.convert(item.file, options, () => {
			item.status = 'converting';
			showItem(item);
			showSummary();
		});
		item.job = job.id;
		showItem(item);

		// A file that was removed or reset while converting has given up its job, so an answer
		// that arrives afterwards (a result, or the pool's "cancelled") is no longer its.
		const isCurrent = (): boolean => item.job === job.id;
		job.result.then(
			(image) => {
				if (!isCurrent()) return;
				item.job = null;
				item.status = 'done';
				item.converted = {
					blob: image.blob,
					name: convertedName(item.file.name, format.extensions[0]),
					url: URL.createObjectURL(image.blob),
				};
				showItem(item);
				showSummary();
			},
			(error: unknown) => {
				if (!isCurrent()) return;
				item.job = null;
				item.status = 'failed';
				item.error = describeError(error instanceof ConvertError ? error.code : 'crashed');
				showItem(item);
				showSummary();
			},
		);
	}

	/** Stops a file's conversion and frees its converted copy. */
	function release(item: Item): void {
		if (item.job !== null) {
			const job = item.job;
			item.job = null;
			pool?.cancel(job);
		}
		if (item.converted) {
			URL.revokeObjectURL(item.converted.url);
			item.converted = null;
		}
	}

	function removeItem(item: Item): void {
		release(item);
		item.row.remove();
		items.splice(items.indexOf(item), 1);
		showSummary();
	}

	/** Changing an option makes every converted file out of date, so they go back to waiting for Convert. */
	function optionsChanged(): void {
		for (const item of items) {
			if (item.status === 'ready' || item.status === 'failed') continue;
			release(item);
			item.status = 'ready';
			showItem(item);
		}
		showSummary();
	}

	async function saveAll(): Promise<void> {
		const converted = items.flatMap((item) => (item.converted ? [item.converted] : []));
		if (converted.length === 0) return;
		downloadAll.disabled = true;
		try {
			const { downloadZip } = await import('client-zip');
			const names = uniqueNames(converted.map((file) => file.name));
			const lastModified = new Date();
			const archive = await downloadZip(converted.map((file, index) => ({ name: names[index], input: file.blob, lastModified }))).blob();
			save(archive, 'converted-images.zip');
		} catch {
			summary.textContent = 'The ZIP file could not be created. Download the files one at a time.';
		} finally {
			downloadAll.disabled = false;
		}
	}

	pick.addEventListener('click', () => input.click());
	input.addEventListener('change', () => {
		addFiles(input.files ?? []);
		// Otherwise choosing the same file again would not count as a change.
		input.value = '';
	});

	targetSelect.addEventListener('change', () => {
		showQuality(true);
		optionsChanged();
	});
	quality.addEventListener('input', () => showQuality(false));
	quality.addEventListener('change', optionsChanged);

	convert.addEventListener('click', start);
	downloadAll.addEventListener('click', () => void saveAll());
	clear.addEventListener('click', () => {
		for (const item of [...items]) removeItem(item);
	});

	// Files are accepted anywhere on the page. A file dropped outside a drop target makes the
	// browser open it in place of the page, which would throw the whole list away.
	window.addEventListener('dragover', (event) => {
		if (!carriesFiles(event)) return;
		event.preventDefault();
		drop.dataset.dragging = '';
	});
	window.addEventListener('dragleave', (event) => {
		// Only leaving the window counts. Moving between elements inside it fires this too.
		if (event.relatedTarget === null) delete drop.dataset.dragging;
	});
	window.addEventListener('drop', (event) => {
		if (!carriesFiles(event)) return;
		event.preventDefault();
		delete drop.dataset.dragging;
		addFiles(droppedFiles(event.dataTransfer));
	});

	showQuality(true);
	showSummary();
}

function carriesFiles(event: DragEvent): boolean {
	return event.dataTransfer?.types.includes('Files') ?? false;
}

function droppedFiles(transfer: DataTransfer | null): File[] {
	const files: File[] = [];
	for (const entry of transfer?.items ?? []) {
		if (entry.kind !== 'file') continue;
		// A dropped folder arrives as an empty file with no type. Skipping it beats reporting "This file is empty."
		if (entry.webkitGetAsEntry?.()?.isDirectory) continue;
		const file = entry.getAsFile();
		if (file) files.push(file);
	}
	return files;
}

/** Hands a file to the browser's downloads. */
function save(blob: Blob, name: string): void {
	const url = URL.createObjectURL(blob);
	const link = document.createElement('a');
	link.href = url;
	link.download = name;
	link.hidden = true;
	document.body.append(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_GRACE_MS);
}

function need<T extends Element>(root: ParentNode, selector: string): T {
	const element = root.querySelector<T>(selector);
	if (!element) throw new Error(`The converter's markup has no ${selector}.`);
	return element;
}
