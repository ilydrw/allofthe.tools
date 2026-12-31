import { canConvertImages, createBrowserWorker } from '../lib/convert/browser-worker.ts';
import { ConvertError, describeError } from '../lib/convert/errors.ts';
import { ConverterPool, poolSize } from '../lib/convert/pool.ts';
import type { ConvertOptions } from '../lib/convert/protocol.ts';
import { convertedName, describeSizeChange, formatBytes, uniqueNames } from '../lib/filenames.ts';
import { defaultBitrate, isMedia, tools, type Target } from '../lib/services.ts';
import { services } from '../config/site.ts';
import { drawSvg, inspectFile, mountImport } from './intake.ts';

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
	source?: Blob;
	label?: string;
	/** An SVG is drawn at the size asked for when it is converted, not when it is added. */
	svg: boolean;
	/** Set while an SVG is being drawn for a conversion, so a drawing that was given up can tell. */
	drawing: object | null;
	checking: boolean;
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

	const service = services.find(({ id }) => id === root.dataset.converter);
	if (!service) throw new Error('Unknown converter');
	const { outputs } = tools[service.id];
	const tool = service.id;
	const media = service.id === 'audio' || service.id === 'video';
	const optionsPanel = need<HTMLElement>(root, '.bench__options');
	const footer = need<HTMLElement>(root, '.bench__footer');
	const width = need<HTMLInputElement>(root, '[data-resize] input');
	const detail = need<HTMLInputElement>(root, '[data-detail-level]');
	const precision = need<HTMLInputElement>(root, '[data-precision]');
	const note = need<HTMLElement>(root, '[data-note]');
	const bitrateField = need<HTMLElement>(root, '[data-bitrate-field]');
	const bitrate = need<HTMLSelectElement>(root, '[data-bitrate]');
	const items: Item[] = [];
	// Started with the first conversion, so a visitor who only reads the page starts no workers.
	let pool: ConverterPool | null = null;

	function target(): Target {
		const format = outputs.find(option => option.id === targetSelect.value);
		if (!format) throw new Error(`The converter cannot write "${targetSelect.value}".`);
		return format;
	}

	/** Shows the quality control only for formats that have one. */
	function showQuality(useDefault: boolean): void {
		const { defaultQuality, id, bitrates = [] } = target();
		bitrateField.hidden = bitrates.length === 0;
		// Each format has its own list, so the choice does not carry over from one to the next.
		if (useDefault) bitrate.replaceChildren(new Option('Auto', '0'), ...bitrates.map(rate => new Option(`${rate} kbit/s`, String(rate))));
		need<HTMLElement>(root, '.trace').hidden = id !== 'svg';
		need<HTMLElement>(root, '[data-resize]').hidden = media || id === 'svg' || id === 'ico';
		showNote();
		qualityField.hidden = defaultQuality === null;
		if (useDefault && defaultQuality !== null) quality.value = String(defaultQuality);
		qualityValue.textContent = quality.value;
	}

	function showNote(): void {
		const { id } = target();
		note.textContent = media ? mediaNote(id)
			: id === 'ico' ? 'Seven sizes from 16 to 256 px. Transparent padding preserves proportions.'
			: id === 'svg' ? 'Traces the first frame at up to 1,600 px.'
			: items.some(item => item.svg) ? 'An SVG is drawn at the width you set, or at its own size if you set none. Image metadata is removed.'
			: 'First frame only. Image metadata is removed.';
	}

	function mediaNote(id: Target['id']): string {
		if (!isMedia(id)) return '';
		const usual = defaultBitrate(id) / 1000;
		if (usual) return `Auto keeps sound that is already in this format as it is, and writes anything else at ${usual} kbit/s.`;
		if (id === 'wav') return 'WAV is not compressed, so its files are large.';
		if (id === 'mp4' || id === 'mov') return 'Written as H.264 video and AAC sound, which play almost everywhere.';
		return 'Video and sound are copied where the format allows. Otherwise the codecs depend on your browser.';
	}

	function addFiles(files: Iterable<File>): void {
		for (const file of files) {
			const fragment = rowTemplate.content.cloneNode(true) as DocumentFragment;
			const item: Item = {
				file, checking: true, svg: false, drawing: null,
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
			void inspect(item);
		}
		showSummary();
	}

	async function inspect(item: Item) {
		try {
			const { label, source, svg } = await inspectFile(item.file, media);
			item.source = source;
			item.svg = svg;
			item.label = label;
			if (items.length === 1 && tool === 'svg' && label === 'SVG' && targetSelect.value === 'svg') {
				targetSelect.value = 'png';
				showQuality(true);
			}
		} catch (error) {
			item.error = describeError(error instanceof ConvertError ? error.code : 'unreadable');
			item.status = 'failed';
		}
		item.checking = false;
		if (!items.includes(item)) return;
		showItem(item);
		showSummary();
	}

	function showItem(item: Item): void {
		const size = (item.label ? item.label + ' · ' : '') + formatBytes(item.file.size);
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
			item.detail.textContent = item.checking ? 'Detecting format…' : size;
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

		const checking = items.some(item => item.checking);
		showNote();
		optionsPanel.hidden = !root.dataset.preset && !items.some(item => !item.checking);
		footer.hidden = items.length === 0;
		convert.disabled = checking || toConvert === 0;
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
		if (!width.parentElement?.hidden && !width.reportValidity()) return;
		pool ??= new ConverterPool(createBrowserWorker, tool === 'image' ? poolSize(navigator.hardwareConcurrency) : 1);
		const format = target();
		const options: ConvertOptions = { target: format.id, quality: Number(quality.value),
			maxWidth: Number(width.value), bitrate: Number(bitrate.value) * 1000, detail: Number(detail.value), precision: Number(precision.value) };
		for (const item of items) {
			if (!item.source) {
				if (!item.checking) {
					item.checking = true;
					void inspect(item);
				}
			} else if (item.status !== 'ready' && item.status !== 'failed') {
				continue;
			} else if (item.svg) {
				void startSvg(pool, item, format, options);
			} else {
				startItem(pool, item, item.source, format, options);
			}
		}
		showSummary();
	}

	/** Draws an SVG at the size this conversion needs, then converts the drawing like any other image. */
	async function startSvg(workers: ConverterPool, item: Item, format: Target, options: ConvertOptions): Promise<void> {
		const drawing = {};
		item.drawing = drawing;
		item.status = 'waiting';
		item.error = null;
		showItem(item);
		let source: Blob | null = null;
		try {
			// An icon's largest size is 256 pixels. Anything else is as wide as asked, or the size the file states.
			source = await drawSvg(item.file, format.id === 'ico' ? { fit: 256 } : { width: options.maxWidth || undefined });
		} catch (error) {
			if (item.drawing !== drawing) return;
			item.status = 'failed';
			item.error = describeError(error instanceof ConvertError ? error.code : 'unreadable');
		}
		// Removed, or sent back to waiting by a changed option, while it was being drawn.
		if (item.drawing !== drawing) return;
		item.drawing = null;
		if (source) startItem(workers, item, source, format, options);
		else showItem(item);
		showSummary();
	}

	function startItem(workers: ConverterPool, item: Item, source: Blob, format: Target, options: ConvertOptions): void {
		item.status = 'waiting';
		item.error = null;
		const job = workers.convert(source, options, () => {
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
		item.drawing = null;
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
		if (!items.length && tool === 'svg') {
			targetSelect.value = 'svg';
			showQuality(true);
		}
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
			save(archive, media ? 'converted-media.zip' : 'converted-images.zip');
		} catch {
			summary.textContent = 'The ZIP file could not be created. Download the files one at a time.';
		} finally {
			downloadAll.disabled = false;
		}
	}

	mountImport(need<HTMLFormElement>(root, '[data-import]'), need(root, '[data-import-status]'), addFiles);
	for (const field of [width, detail, precision]) field.addEventListener('input', optionsChanged);
	window.addEventListener('paste', event => {
		if (event.clipboardData?.files.length) addFiles(event.clipboardData.files);
	});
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
	bitrate.addEventListener('change', optionsChanged);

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
