import {
	ALL_FORMATS, HLS, BlobSource, BufferTarget, Conversion, Input, Output, Mp3OutputFormat,
	WavOutputFormat, Mp4OutputFormat, OggOutputFormat, WebMOutputFormat, MovOutputFormat, MkvOutputFormat,
} from 'mediabunny';
import { isAudio, type MediaTarget } from '../services.ts';
import { ConvertError } from './errors.ts';

const formats = {
	mp3: Mp3OutputFormat, wav: WavOutputFormat, m4a: Mp4OutputFormat, ogg: OggOutputFormat,
	mp4: Mp4OutputFormat, webm: WebMOutputFormat, mov: MovOutputFormat, mkv: MkvOutputFormat,
};
let mp3Ready = false;
export async function transcode(file: Blob, target: MediaTarget) {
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
		if (audioOnly ? !await input.getPrimaryAudioTrack() : !await input.getPrimaryVideoTrack()) {
			throw new ConvertError(audioOnly ? 'no-audio' : 'no-video');
		}
		const format = new formats[target]();
		const output = new Output({ format, target: new BufferTarget() });
		const conversion = await Conversion.init({
			input, output, tracks: 'primary', video: { discard: audioOnly },
			audio: target === 'm4a' ? { codec: 'aac' } : {},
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
