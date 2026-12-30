import { sniffImageFormat } from './sniff.ts';

export function detect(bytes: Uint8Array) {
	const image = sniffImageFormat(bytes);
	if (image) return { family: 'image', label: image.toUpperCase(), mime: 'image/' + image };
	const text = new TextDecoder('latin1').decode(bytes);
	if (/^\s*(?:<\?xml[^>]*>\s*|<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(new TextDecoder().decode(bytes))) {
		return { family: 'image', label: 'SVG', mime: 'image/svg+xml' };
	}
	const audio = (label: string, mime: string) => ({ family: 'audio', label, mime: 'audio/' + mime });
	if (text.startsWith('RIFF') && text.startsWith('WAVE', 8)) return audio('WAV','wav');
	if (text.startsWith('fLaC')) return audio('FLAC','flac');
	if (text.startsWith('OggS')) return audio('Ogg','ogg');
	if (text.startsWith('ftyp', 4)) {
		if (text.startsWith('M4A', 8)) return audio('M4A','mp4');
		const mov = text.startsWith('qt  ', 8);
		return { family: 'media', label: mov ? 'MOV' : 'MP4', mime: mov ? 'video/quicktime' : 'video/mp4' };
	}
	if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
		const webm = text.includes('webm');
		return { family: 'media', label: webm ? 'WebM' : 'MKV', mime: webm ? 'video/webm' : 'video/x-matroska' };
	}
	if (bytes[0] === 255 && ((bytes[1] ?? 0) & 246) === 240) return audio('AAC','aac');
	if (text.startsWith('ID3') || (bytes[0] === 255 && ((bytes[1] ?? 0) & 224) === 224)) return audio('MP3','mpeg');
	return null;
}
