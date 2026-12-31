import assert from 'node:assert/strict';
import { test } from 'node:test';
import { conversions } from '../../src/lib/conversions.ts';
import { mediaConversionNotes, mediaConversions, mediaFormats } from '../../src/lib/media-formats.ts';
import { conversionPages } from '../../src/lib/pages.ts';
import { defaultBitrate, isAudio, isMedia, tools } from '../../src/lib/services.ts';

test('every sound and video format is paired with every other the converters can write', () => {
	const slugs = mediaConversions.map((conversion) => conversion.slug);
	// Five audio sources to the three other audio formats (FLAC to all four), four video sources to four audio and three video formats.
	assert.equal(slugs.length, 4 * 3 + 4 + 4 * 4 + 4 * 3);
	for (const slug of ['mp4-to-mp3', 'wav-to-mp3', 'flac-to-mp3', 'webm-to-mp4', 'mov-to-mp4', 'mkv-to-mp4', 'm4a-to-mp3']) assert.ok(slugs.includes(slug), slug);
	for (const { source, target, service } of mediaConversions) {
		assert.notEqual(source.id, target.id);
		assert.ok(target.output, `${target.label} can be written`);
		assert.ok(source.kind === 'video' || target.kind === 'audio', `${source.label} to ${target.label}: sound cannot become video`);
		assert.equal(service, target.kind);
	}
	assert.ok(!slugs.some((slug) => slug.endsWith('-to-flac')), 'FLAC is read, not written');
});

test('no two pages share an address, and each opens a format its tool offers', () => {
	const slugs = conversionPages.map((page) => page.slug);
	assert.equal(new Set(slugs).size, slugs.length);
	assert.equal(slugs.length, conversions.length + mediaConversions.length);
	for (const page of conversionPages) {
		assert.ok(tools[page.service].outputs.some((option) => option.id === page.preset), `${page.slug} presets ${page.preset}`);
		assert.ok(page.notes.length > 0, `${page.slug} says what changes`);
	}
});

test('the notes say what a conversion costs', () => {
	const notes = (slug: string) => {
		const conversion = mediaConversions.find((candidate) => candidate.slug === slug);
		assert.ok(conversion, slug);
		return mediaConversionNotes(conversion).join(' ');
	};
	assert.match(notes('mp4-to-mp3'), /Only the sound is kept/);
	assert.match(notes('wav-to-mp3'), /discards some detail/);
	assert.doesNotMatch(notes('wav-to-mp3'), /lost detail already/);
	assert.match(notes('mp3-to-wav'), /does not come back/);
	assert.match(notes('flac-to-wav'), /nothing is lost/);
	assert.match(notes('webm-to-mp4'), /H\.264 video and AAC sound/);
	assert.match(notes('mp4-to-webm'), /encoded again/);
	for (const conversion of mediaConversions) assert.doesNotMatch(mediaConversionNotes(conversion).join(' '), /\bA (MP|M4|MOV|MKV|Ogg)/, conversion.slug);
});

test('audio formats that compress have a bitrate list that includes their usual one', () => {
	for (const format of mediaFormats) {
		if (format.defaultBitrate === null) {
			assert.deepEqual(format.bitrates, [], format.label);
			continue;
		}
		assert.ok(format.bitrates.includes(format.defaultBitrate), format.label);
		assert.deepEqual([...format.bitrates].sort((a, b) => a - b), [...format.bitrates], `${format.label} lists bitrates in order`);
	}
	assert.equal(defaultBitrate('mp3'), 192_000);
	assert.equal(defaultBitrate('wav'), 0);
	assert.equal(defaultBitrate('mp4'), 0);
	assert.deepEqual(tools.audio.outputs.map((option) => option.id), ['mp3', 'wav', 'm4a', 'ogg']);
	assert.deepEqual(tools.video.outputs.map((option) => option.id), ['mp4', 'webm', 'mov', 'mkv']);
	assert.ok(isMedia('mkv') && isAudio('ogg') && !isAudio('mp4') && !isMedia('flac') && !isMedia('png'));
});
