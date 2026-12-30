import { isMedia } from '../services.ts';
import { ConvertError } from './errors.ts';
import type { ConvertedFile, ConvertOptions, ConvertRequest, ConvertResponse } from './protocol.ts';

/**
 * The part of a worker the pool needs. src/lib/convert/browser-worker.ts wraps a real Worker in
 * this; tests pass a stand-in.
 */
export interface PoolWorker {
	send(request: ConvertRequest): void;
	/** Called with each response, or with null once the worker has failed and cannot be used again. */
	listen(listener: (response: ConvertResponse | null) => void): void;
	stop(): void;
}

export interface ConvertJob {
	id: number;
	result: Promise<ConvertedFile>;
}

interface Job {
	id: number;
	request: ConvertRequest;
	onStart: (() => void) | undefined;
	resolve(image: ConvertedFile): void;
	reject(error: ConvertError): void;
}

/**
 * How many images to convert at once: half the cores, between one and four. Each worker holds
 * a whole decoded image (four bytes a pixel), and the AVIF encoder starts threads of its own,
 * so one worker per core would exhaust a phone's memory long before it saved any time.
 */
export function poolSize(cores: number | undefined): number {
	if (cores === undefined || !Number.isFinite(cores)) return 1;
	return Math.min(4, Math.max(1, Math.floor(cores / 2)));
}

/** Runs conversions on a fixed number of workers, in the order they were asked for. */
export class ConverterPool {
	#createWorker: () => PoolWorker;
	#size: number;
	#queue: Job[] = [];
	#idle: PoolWorker[] = [];
	/** Each busy worker and its job. The job is null once it has been cancelled. */
	#busy = new Map<PoolWorker, Job | null>();
	#nextId = 1;

	constructor(createWorker: () => PoolWorker, size: number) {
		this.#createWorker = createWorker;
		this.#size = Math.max(1, size);
	}

	/** onStart runs when a worker takes the job, which may be long after it was queued. */
	convert(file: Blob, options: ConvertOptions, onStart?: () => void): ConvertJob {
		const id = this.#nextId++;
		const result = new Promise<ConvertedFile>((resolve, reject) => {
			this.#queue.push({ id, request: { id, file, options }, onStart, resolve, reject });
		});
		this.#dispatch();
		return { id, result };
	}

	/**
	 * Gives up on a job, whose result then rejects with 'cancelled'. Short image jobs finish in
	 * the existing worker so the next file can reuse its initialized codecs.
	 */
	cancel(id: number): void {
		const queued = this.#queue.findIndex((job) => job.id === id);
		if (queued !== -1) {
			const [job] = this.#queue.splice(queued, 1);
			job?.reject(new ConvertError('cancelled'));
			return;
		}
		for (const [worker, job] of this.#busy) {
			if (job?.id === id) {
				// Video encodes and tracing can take minutes. Release their working memory immediately.
				const target = job.request.options.target;
				if (isMedia(target) || target === 'svg') {
					this.#busy.delete(worker);
					worker.stop();
					this.#dispatch();
				} else {
					this.#busy.set(worker, null);
				}
				job.reject(new ConvertError('cancelled'));
				return;
			}
		}
	}

	/** Stops every worker. Jobs that have not finished reject with 'cancelled'. */
	destroy(): void {
		const unfinished = [...this.#queue, ...this.#busy.values()];
		const workers = [...this.#idle, ...this.#busy.keys()];
		this.#queue = [];
		this.#idle = [];
		this.#busy.clear();
		for (const worker of workers) worker.stop();
		for (const job of unfinished) job?.reject(new ConvertError('cancelled'));
	}

	#dispatch(): void {
		while (this.#queue.length > 0) {
			const worker = this.#idle.pop() ?? this.#start();
			if (!worker) return;
			const job = this.#queue.shift();
			if (!job) {
				this.#idle.push(worker);
				return;
			}
			this.#busy.set(worker, job);
			job.onStart?.();
			worker.send(job.request);
		}
	}

	/** A new worker if the pool has room for one. */
	#start(): PoolWorker | undefined {
		if (this.#busy.size + this.#idle.length >= this.#size) return undefined;
		let worker: PoolWorker;
		try {
			worker = this.#createWorker();
		} catch {
			// With no way to start a worker nothing queued can ever run. Failing the jobs is
			// better than leaving them waiting forever.
			const stranded = this.#queue;
			this.#queue = [];
			for (const job of stranded) job.reject(new ConvertError('crashed'));
			return undefined;
		}
		worker.listen((response) => this.#settle(worker, response));
		return worker;
	}

	#settle(worker: PoolWorker, response: ConvertResponse | null): void {
		const wasBusy = this.#busy.has(worker);
		// A worker the pool has already stopped can still deliver a message that was in flight.
		if (!wasBusy && !this.#idle.includes(worker)) return;

		const job = this.#busy.get(worker) ?? null;
		this.#busy.delete(worker);

		// No response, one from a worker that had no job, or one for a different job means the
		// worker and the pool disagree about what it is doing. Nothing it says can be trusted.
		const answer = response !== null && wasBusy && (job === null || response.id === job.id) ? response : null;

		// After a failed encode a WebAssembly codec may be left unusable: one that ran out of
		// memory stays that way. Replacing the worker costs one codec load from the browser's cache.
		if (answer !== null && (answer.ok || answer.code !== 'encode-failed')) {
			this.#idle.push(worker);
		} else {
			this.#idle = this.#idle.filter((other) => other !== worker);
			worker.stop();
		}

		if (job) {
			if (answer === null) {
				job.reject(new ConvertError('crashed'));
			} else if (answer.ok) {
				job.resolve({ blob: answer.blob, width: answer.width, height: answer.height });
			} else {
				job.reject(new ConvertError(answer.code));
			}
		}
		this.#dispatch();
	}
}
