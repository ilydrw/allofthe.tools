/** Every way a conversion can end without a file. */
export type ConvertErrorCode =
	| 'media' | 'no-audio' | 'no-video' | 'trace'
	| 'empty'
	| 'unreadable'
	| 'heic'
	| 'tiff'
	| 'too-large'
	| 'encode-failed'
	| 'crashed'
	| 'cancelled';

export class ConvertError extends Error {
	code: ConvertErrorCode;

	constructor(code: ConvertErrorCode) {
		super(code);
		this.name = 'ConvertError';
		this.code = code;
	}
}

/** What the person sees: what happened and, where there is something to do, what. */
export function describeError(code: ConvertErrorCode): string {
	switch (code) {
		case 'no-audio': return 'No audio track found. Choose a file with sound.';
		case 'no-video': return 'No video track found. Try the audio converter.';
		case 'media': return 'This browser cannot convert these tracks. Try another output format or browser.';
		case 'trace': return 'No shapes found. Increase detail or try a different image.';
		case 'empty':
			return 'This file is empty.';
		case 'unreadable':
			return 'This is not an image this browser can open.';
		case 'heic':
			return 'This browser cannot open HEIC photos.';
		case 'tiff':
			return 'This browser cannot open TIFF images.';
		case 'too-large':
			return 'This image is too large for this browser to convert.';
		case 'encode-failed':
			return 'Converting this image failed. Very large images can exceed what the browser allows.';
		case 'crashed':
			return 'The converter stopped unexpectedly. Convert this file again.';
		case 'cancelled':
			return 'Cancelled.';
	}
}
