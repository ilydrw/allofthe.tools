import { isMedia } from '../services.ts';
import { convertImage } from './engine.ts';
import { ConvertError } from './errors.ts';
import type { ConvertRequest, ConvertResponse } from './protocol.ts';

/** The worker's side of the conversation: one request in, one response out. */

// Typed by hand: TypeScript's "webworker" library clashes with the DOM one the pages need.
const scope = self as unknown as {
	addEventListener(type: 'message', listener: (event: MessageEvent<ConvertRequest>) => void): void;
	postMessage(message: ConvertResponse): void;
};

scope.addEventListener('message', (event) => {
	void respond(event.data);
});

async function respond({ id, file, options }: ConvertRequest): Promise<void> {
	let response: ConvertResponse;
	try {
		const result = isMedia(options.target)
			? await (await import('./media.ts')).transcode(file, options.target, options.bitrate)
			: await convertImage(file, options);
		response = { id, ok: true, ...result };
	} catch (error) {
		response = { id, ok: false, code: error instanceof ConvertError ? error.code : isMedia(options.target) ? 'media' : 'encode-failed' };
	}
	scope.postMessage(response);
}
