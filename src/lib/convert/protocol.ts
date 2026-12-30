import type { Target } from '../services.ts';
import type { ConvertErrorCode } from './errors.ts';

/** The messages the page and its conversion workers exchange. */

export interface ConvertOptions {
	target: Target['id'];
	precision?: number;
	detail?: number;
	maxWidth?: number;
	/** Bits a second for the sound of an audio file. 0 or absent keeps the original where it can. */
	bitrate?: number;
	/** 1 to 100. Ignored by formats without a quality setting. */
	quality: number;
}

export interface ConvertRequest {
	id: number;
	file: Blob;
	options: ConvertOptions;
}

export interface ConvertedFile {
	blob: Blob;
	width?: number;
	height?: number;
}

export type ConvertResponse = ({ id: number; ok: true } & ConvertedFile) | { id: number; ok: false; code: ConvertErrorCode };
