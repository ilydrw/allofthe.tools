import type { Service } from '../config/site.ts';
import { conversionNotes, conversions } from './conversions.ts';
import { mediaConversionNotes, mediaConversions } from './media-formats.ts';
import type { Target } from './services.ts';

/** What a conversion page needs, whichever list the conversion came from. */
export interface ConversionPage {
	slug: string;
	service: Service;
	source: { id: string; label: string; summary: string };
	target: { id: string; label: string; summary: string };
	/** What the converter on the page starts on. */
	preset: Target['id'];
	/** "images", "audio", "video": what the description says is being converted. */
	subject: string;
	notes: string[];
}

/** Every conversion page of the site, images first. */
export const conversionPages: readonly ConversionPage[] = [
	...conversions.map((conversion) => ({
		...conversion,
		service: 'image' as const,
		preset: conversion.target.id,
		subject: `${conversion.source.label} images`,
		notes: conversionNotes(conversion),
	})),
	...mediaConversions.map((conversion) => ({
		...conversion,
		// Every target of a media conversion is a format the converters write, so it is one of their options.
		preset: conversion.target.id as Target['id'],
		subject: conversion.source.kind === 'video' && conversion.target.kind === 'audio' ? `the sound of ${conversion.source.label} videos` : `${conversion.source.label} files`,
		notes: mediaConversionNotes(conversion),
	})),
];
