/**
 * The sound and video formats the site knows about. The audio and video converters' options,
 * their conversion pages and the copy on each page are derived from this list, as the image
 * ones are from src/lib/formats.ts.
 *
 * To add a format, add it here and teach src/lib/convert/media.ts to write it.
 */

export type MediaFormatId = 'mp3' | 'wav' | 'm4a' | 'ogg' | 'flac' | 'mp4' | 'webm' | 'mov' | 'mkv';

export interface MediaFormat {
	id: MediaFormatId;
	label: string;
	/** Used in page addresses such as /mp4-to-mp3. */
	slug: string;
	kind: 'audio' | 'video';
	/** The converter can write it. */
	output: boolean;
	/** Keeps every sample exactly. */
	lossless: boolean;
	/**
	 * The bitrates offered for its sound, in kbit/s, or none when the format has no such setting.
	 * M4A stops at 192: the AAC encoders built into browsers accept nothing higher.
	 */
	bitrates: readonly number[];
	/** The bitrate used when none is chosen and the sound cannot be copied, in kbit/s. */
	defaultBitrate: number | null;
	/** One sentence on what the format is for, shown on its conversion pages. */
	summary: string;
}

export const mediaFormats: readonly MediaFormat[] = [
	{
		id: 'mp3', label: 'MP3', slug: 'mp3', kind: 'audio', output: true, lossless: false,
		bitrates: [96, 128, 160, 192, 256, 320], defaultBitrate: 192,
		summary: 'MP3 plays on every device and in every app. It makes sound small by discarding detail most people cannot hear.',
	},
	{
		id: 'wav', label: 'WAV', slug: 'wav', kind: 'audio', output: true, lossless: true,
		bitrates: [], defaultBitrate: null,
		summary: 'WAV stores sound without compressing it, so nothing is lost and its files are about ten times the size of an MP3.',
	},
	{
		id: 'm4a', label: 'M4A', slug: 'm4a', kind: 'audio', output: true, lossless: false,
		bitrates: [96, 128, 160, 192], defaultBitrate: 160,
		summary: 'M4A holds AAC sound, which is a little smaller than MP3 at the same quality and plays on phones, computers and most players.',
	},
	{
		id: 'ogg', label: 'Ogg', slug: 'ogg', kind: 'audio', output: true, lossless: false,
		bitrates: [64, 96, 128, 160, 192, 256], defaultBitrate: 128,
		summary: 'Ogg holds Opus or Vorbis sound. Opus is the smallest of the formats here at the same quality, but Apple devices and older players may not open it.',
	},
	{
		id: 'flac', label: 'FLAC', slug: 'flac', kind: 'audio', output: false, lossless: true,
		bitrates: [], defaultBitrate: null,
		summary: 'FLAC compresses sound without losing any of it, at about half the size of a WAV.',
	},
	{
		id: 'mp4', label: 'MP4', slug: 'mp4', kind: 'video', output: true, lossless: false,
		bitrates: [], defaultBitrate: null,
		summary: 'MP4 with H.264 video and AAC sound plays on almost every phone, computer, television and website.',
	},
	{
		id: 'webm', label: 'WebM', slug: 'webm', kind: 'video', output: true, lossless: false,
		bitrates: [], defaultBitrate: null,
		summary: 'WebM is made for the web. It plays in every current browser, but many phones, televisions and editing apps do not open it.',
	},
	{
		id: 'mov', label: 'MOV', slug: 'mov', kind: 'video', output: true, lossless: false,
		bitrates: [], defaultBitrate: null,
		summary: 'MOV is the format of iPhone recordings and Apple apps. Its contents are usually the same as an MP4.',
	},
	{
		id: 'mkv', label: 'MKV', slug: 'mkv', kind: 'video', output: true, lossless: false,
		bitrates: [], defaultBitrate: null,
		summary: 'MKV can hold almost any kind of video and sound, which suits archives and desktop players more than phones and websites.',
	},
];

/** One page of the site: turning one sound or video format into another. */
export interface MediaConversion {
	source: MediaFormat;
	target: MediaFormat;
	/** The converter the page shows: a video turned into an audio format is the audio converter's job. */
	service: 'audio' | 'video';
	/** The page address without the leading slash: "mp4-to-mp3". */
	slug: string;
}

/** Every format paired with every other format the converters can write. A video can become sound, not the reverse. */
export const mediaConversions: readonly MediaConversion[] = mediaFormats.flatMap((source) =>
	mediaFormats
		.filter((target) => target.output && target.id !== source.id && (source.kind === 'video' || target.kind === 'audio'))
		.map((target) => ({ source, target, service: target.kind, slug: `${source.slug}-to-${target.slug}` })),
);

/** What someone should know before converting, most important first. */
export function mediaConversionNotes({ source, target }: MediaConversion): string[] {
	const notes: string[] = [];
	if (target.kind === 'video') {
		if (target.id === 'mp4' || target.id === 'mov') {
			notes.push(`${target.label} is written with H.264 video and AAC sound, which play almost everywhere.`);
			notes.push(source.id === 'mp4' || source.id === 'mov'
				? 'Video and sound that are already H.264 and AAC are copied unchanged, so nothing is lost and it takes seconds.'
				: 'Video and sound in other codecs are encoded again. That takes about as long as the video plays and loses a little detail.');
		} else if (target.id === 'webm') {
			notes.push('WebM cannot hold H.264 video or AAC sound, so both are encoded again as VP9 or AV1 and Opus. That takes about as long as the video plays and loses a little detail.');
		} else {
			notes.push('MKV holds almost any codec, so the video and sound are copied unchanged wherever possible.');
		}
		notes.push('Only the main video and sound tracks are kept. Subtitles and extra tracks are dropped.');
		return notes;
	}
	if (source.kind === 'video') notes.push('Only the sound is kept. The picture is dropped.');
	if (target.lossless) {
		notes.push(source.lossless
			? `${target.label} keeps every sample exactly, so nothing is lost.`
			: `${target.label} stores sound uncompressed, so the file is much larger. Detail the ${source.label} already discarded does not come back.`);
	} else {
		notes.push(`${target.label} discards some detail to make the file smaller. The bitrate setting controls how much.`);
		if (!source.lossless) notes.push(`${source.label} sound has usually lost detail already, and encoding it again loses a little more.`);
		if (source.kind === 'video') notes.push(`Sound that is already in a codec ${target.label} holds is copied unchanged, unless you choose a bitrate.`);
	}
	return notes;
}
