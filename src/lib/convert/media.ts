import {
	ALL_FORMATS, HLS, BlobSource, BufferTarget, Conversion, Input, Output, Mp3OutputFormat,
	WavOutputFormat, Mp4OutputFormat, OggOutputFormat, WebMOutputFormat, MovOutputFormat, MkvOutputFormat,
	Quality, canEncodeAudio, canEncodeVideo,
} from 'mediabunny';
import { defaultBitrate, isAudio, type MediaTarget } from '../services.ts';
import { ConvertError } from './errors.ts';

const formats = {
	mp3: Mp3OutputFormat, wav: WavOutputFormat, m4a: Mp4OutputFormat, ogg: OggOutputFormat,
	mp4: Mp4OutputFormat, webm: WebMOutputFormat, mov: MovOutputFormat, mkv: MkvOutputFormat,
};
/**
 * MP4, MOV and M4A can hold almost any codec, but the players people convert to them for (phones,
 * QuickTime, TVs, editors) expect H.264 video and AAC sound. Without this a WebM's VP9 and Opus
 * are copied across unchanged and the new file plays in no more places than the old one.
 */
const WIDELY_PLAYED = new Set<MediaTarget>(['mp4', 'mov', 'm4a']);
let mp3Ready = false;
let aacReady = false;

/** Some browsers (Chrome on Linux, for one) have no AAC encoder of their own. Where there is one, it is faster. */
async function ensureAacEncoder() {
	if (aacReady) return;
	if (!await canEncodeAudio('aac')) {
		const { registerAacEncoder } = await import('@mediabunny/aac-encoder');
		const { default: url } = await import('../../../node_modules/@mediabunny/aac-encoder/dist/bundles/mediabunny-aac-encoder.worker.js?url');
		Reflect.set(globalThis, Symbol.for('@mediabunny/aac-encoder:workerUrl'), url);
		registerAacEncoder();
	}
	aacReady = true;
}

/**
 * How far a track may be moved in time so that it can be copied instead of re-encoded. AAC and
 * Opus start a few hundredths of a second before zero, which MKV, WebM and MP3 cannot express.
 * Without this allowance such a track is decoded and encoded again, losing detail to save a
 * shift nobody can hear. Tracks stay in step with each other either way.
 */
const COPY_SHIFT_SECONDS = 0.1;

/**
 * `bitrate` is in bits a second for the sound of an audio file. Without one, sound already in a
 * codec the new file can hold is copied untouched, and anything else is encoded at the format's
 * usual bitrate.
 */
export async function transcode(file: Blob, target: MediaTarget, bitrate?: number) {
	const widelyPlayed = WIDELY_PLAYED.has(target);
	if (widelyPlayed) await ensureAacEncoder();
	if (target === 'mp3' && !mp3Ready) {
		const { registerMp3Encoder } = await import('@mediabunny/mp3-encoder');
		const { default: url } = await import('../../../node_modules/@mediabunny/mp3-encoder/dist/bundles/mediabunny-mp3-encoder.worker.js?url');
		Reflect.set(globalThis, Symbol.for('@mediabunny/mp3-encoder:workerUrl'), url);
		registerMp3Encoder();
		mp3Ready = true;
	}
	const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS.filter(f => f !== HLS) });
	try {
		const audioOnly = isAudio(target);
		const sound = await input.getPrimaryAudioTrack();
		if (audioOnly ? !sound : !await input.getPrimaryVideoTrack()) {
			throw new ConvertError(audioOnly ? 'no-audio' : 'no-video');
		}
		const format = new formats[target]();
		const usual = defaultBitrate(target);
		const soundCodec = await sound?.getCodec();
		const fits = !!soundCodec && (widelyPlayed ? soundCodec === 'aac' : format.getSupportedAudioCodecs().includes(soundCodec));
		// Asking for a bitrate always re-encodes, so it is only asked for when the sound cannot be copied anyway.
		const wanted = audioOnly && usual ? bitrate || (fits ? 0 : usual) : 0;
		const output = new Output({ format, target: new BufferTarget() });
		const conversion = await Conversion.init({
			input, output, tracks: 'primary',
			// A browser that cannot write H.264 still makes a file, with whichever codec it can write.
			video: audioOnly ? { discard: true } : widelyPlayed && await canEncodeVideo('avc') ? { codec: 'avc' } : {},
			audio: { ...(widelyPlayed && { codec: 'aac' as const }), ...(wanted && { quality: new Quality({ bitrate: wanted }) }) },
			copy: { shiftTolerance: COPY_SHIFT_SECONDS },
			showWarnings: false,
		});
		if (!conversion.isValid || conversion.discardedTracks.some(({track, reason}) =>
			(track.isAudioTrack() || (!audioOnly && track.isVideoTrack())) && reason !== 'discarded_by_user'
		)) throw new ConvertError('media');
		await conversion.execute();
		const buffer = output.target.buffer;
		if (!buffer?.byteLength) throw new ConvertError('media');
		return { blob: new Blob([buffer], { type: target === 'm4a' ? 'audio/mp4' : format.mimeType }) };
	} finally {
		input.dispose();
	}
}
