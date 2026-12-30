import type { Service } from '../config/site.ts';
import { outputFormats, inputAccept, type ImageFormatId } from './formats.ts';
import { mediaFormats, type MediaFormat, type MediaFormatId } from './media-formats.ts';

export type MediaTarget = Exclude<MediaFormatId, 'flac'>;
export interface Target {
	id: ImageFormatId | MediaTarget | 'svg';
	label: string;
	extensions: readonly [string, ...string[]];
	defaultQuality: number | null;
	/** The bitrates offered for an audio format, in kbit/s. */
	bitrates?: readonly number[];
}

const writable = mediaFormats.filter((format): format is MediaFormat & { id: MediaTarget } => format.output);
const audio = writable.filter((format) => format.kind === 'audio');
const video = writable.filter((format) => format.kind === 'video');

function option({ id, label, bitrates }: { id: MediaTarget | 'svg'; label: string; bitrates?: readonly number[] }): Target {
	return { id, label, extensions: [id], defaultQuality: null, bitrates };
}
export const tools: Record<Service, {accept: string; hint: string; outputs: readonly Target[]}> = {
	image: { accept: inputAccept + ',.svg,.heic,.tiff', hint: 'PNG, JPG, WebP, AVIF, GIF, BMP or SVG', outputs: outputFormats },
	audio: { accept: 'audio/*,video/*', hint: 'Audio files or videos with sound', outputs: audio.map(option) },
	video: { accept: 'video/*,.mkv,.mov', hint: 'MP4, WebM, MOV or MKV', outputs: video.map(option) },
	svg: { accept: inputAccept + ',.svg', hint: 'Trace an image or export an SVG as pixels', outputs: [option({ id: 'svg', label: 'SVG' }), ...outputFormats] },
};
export function isMedia(id: string): id is MediaTarget {
	return writable.some(format => format.id === id);
}
export function isAudio(id: string) {
	return audio.some(format => format.id === id);
}
/** The bitrate an audio format is written at when none is chosen, in bits a second, or 0 when it has no such setting. */
export function defaultBitrate(id: MediaTarget): number {
	return (writable.find(format => format.id === id)?.defaultBitrate ?? 0) * 1000;
}
