import { imageFormats, type ImageFormat } from './formats.ts';

/** One page of the site: turning one format into another. */
export interface Conversion {
	source: ImageFormat;
	target: ImageFormat;
	/** The page address without the leading slash: "png-to-jpg". */
	slug: string;
}

/** Every format the browser can open, paired with every other format the converter can write. */
export const conversions: readonly Conversion[] = imageFormats
	.filter((source) => source.input)
	.flatMap((source) =>
		imageFormats
			.filter((target) => target.output && target.id !== source.id)
			.map((target) => ({ source, target, slug: `${source.slug}-to-${target.slug}` })),
	);

export function findConversion(slug: string): Conversion | undefined {
	return conversions.find((conversion) => conversion.slug === slug);
}

/** What someone should know before converting, most important first. */
export function conversionNotes({ source, target }: Conversion): string[] {
	const notes: string[] = [];
	if (source.transparency && !target.transparency) {
		notes.push(`${target.label} has no transparency. Transparent areas become white.`);
	}
	if (source.id === 'gif') {
		notes.push('Only the first frame of an animated GIF is converted.');
	}
	if (target.id === 'ico') {
		notes.push('The image fits inside each square icon with transparent padding.');
		return notes;
	}
	if (target.defaultQuality !== null) {
		notes.push(`${target.label} discards some detail to make the file smaller. The quality setting controls how much.`);
	} else if (source.defaultQuality !== null) {
		notes.push(`${target.label} keeps every pixel exactly, so the file is usually larger than the original. Detail the ${source.label} already discarded does not come back.`);
	} else {
		notes.push(`${target.label} keeps every pixel exactly.`);
	}
	if (target.id === 'avif') {
		notes.push('AVIF takes longer to create than the other formats. A large photo can take several seconds.');
	}
	return notes;
}
