import type { ImageFormatId } from '../formats.ts';
import type { ConvertErrorCode } from './errors.ts';

/** The messages the page and its conversion workers exchange. */

export interface ConvertOptions {
	target: ImageFormatId;
	/** 1 to 100. Ignored by formats without a quality setting. */
	quality: number;
}

export interface ConvertRequest {
	id: number;
	file: Blob;
	options: ConvertOptions;
}

export interface ConvertedImage {
	blob: Blob;
	width: number;
	height: number;
}

export type ConvertResponse = ({ id: number; ok: true } & ConvertedImage) | { id: number; ok: false; code: ConvertErrorCode };
