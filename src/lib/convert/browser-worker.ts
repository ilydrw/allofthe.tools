import type { PoolWorker } from './pool.ts';
import type { ConvertResponse } from './protocol.ts';

/** Starts a real conversion worker for the pool. */
export function createBrowserWorker(): PoolWorker {
	// Written out in full so the bundler sees it and builds worker.ts as its own file.
	const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
	return {
		send: (request) => worker.postMessage(request),
		listen: (listener) => {
			worker.onmessage = (event: MessageEvent<ConvertResponse>) => listener(event.data);
			// An error that escapes the worker, or a script that fails to load, leaves it in an unknown state.
			worker.onerror = () => listener(null);
			worker.onmessageerror = () => listener(null);
		},
		stop: () => worker.terminate(),
	};
}

/** Whether this browser has everything the converter needs. */
export function canConvertImages(): boolean {
	return typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap !== 'undefined';
}
