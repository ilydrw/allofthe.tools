import type { Service } from '../config/site.ts';
import { outputFormats, inputAccept, type ImageFormatId } from './formats.ts';

const audio = ['mp3', 'wav', 'm4a', 'ogg'] as const;
const video = ['mp4', 'webm', 'mov', 'mkv'] as const;
export type MediaTarget = typeof audio[number] | typeof video[number];
export interface Target {
	id: ImageFormatId | MediaTarget | 'svg';
	label: string;
	extensions: readonly [string, ...string[]];
	defaultQuality: number | null;
}

function option(id: MediaTarget | 'svg'): Target {
	return { id, label: id.toUpperCase(), extensions: [id], defaultQuality: null };
}
export const tools: Record<Service, {accept: string; hint: string; outputs: readonly Target[]}> = {
	image: { accept: inputAccept + ',.svg,.heic,.tiff', hint: 'PNG, JPG, WebP, AVIF, GIF, BMP or SVG', outputs: outputFormats },
	audio: { accept: 'audio/*,video/*', hint: 'Audio files or videos with sound', outputs: audio.map(option) },
	video: { accept: 'video/*,.mkv,.mov', hint: 'MP4, WebM, MOV or MKV', outputs: video.map(option) },
	svg: { accept: inputAccept + ',.svg', hint: 'Trace an image or export an SVG as pixels', outputs: [option('svg'), ...outputFormats] },
};
export function isMedia(id: string): id is MediaTarget {
	return [...audio, ...video].some(value => value === id);
}
export function isAudio(id: string) {
	return audio.some(value => value === id);
}
