import assert from 'node:assert/strict';
import { test } from 'node:test';
import { conversionNotes, conversions, findConversion } from '../../src/lib/conversions.ts';
import { findOutputFormat, imageFormats, inputAccept, inputFormats, outputFormats } from '../../src/lib/formats.ts';

test('every format has its own id, address segment and first extension', () => {
	for (const key of ['id', 'slug'] as const) {
		const values = imageFormats.map((format) => format[key]);
		assert.equal(new Set(values).size, values.length, `duplicate ${key}`);
	}
	for (const format of imageFormats) {
		assert.match(format.slug, /^[a-z0-9]+$/, `${format.id} slug`);
		assert.match(format.mime, /^image\/[a-z0-9.+-]+$/, `${format.id} mime`);
		assert.match(format.extensions[0], /^[a-z0-9]+$/, `${format.id} extension`);
	}
});

test('a format without a quality setting has no default quality, and the rest stay in range', () => {
	for (const format of outputFormats) {
		if (format.defaultQuality === null) continue;
		assert.ok(format.defaultQuality >= 1 && format.defaultQuality <= 100, `${format.id} quality`);
	}
	assert.equal(findOutputFormat('png')?.defaultQuality, null);
});

test('findOutputFormat accepts only formats the converter can write', () => {
	assert.equal(findOutputFormat('webp')?.label, 'WebP');
	assert.equal(findOutputFormat('gif'), undefined);
	assert.equal(findOutputFormat('WEBP'), undefined);
	assert.equal(findOutputFormat(42), undefined);
	assert.equal(findOutputFormat(null), undefined);
});

test('the file picker is offered every readable format by type and by extension', () => {
	const offered = inputAccept.split(',');
	for (const format of inputFormats) {
		assert.ok(offered.includes(format.mime), format.mime);
		for (const extension of format.extensions) assert.ok(offered.includes(`.${extension}`), extension);
	}
});

test('there is one conversion for every readable format and every other writable one', () => {
	const expected = inputFormats.length * outputFormats.length - inputFormats.filter((format) => format.output).length;
	assert.equal(conversions.length, expected);
	assert.equal(findConversion('png-to-ico')?.target.id, 'ico');
	for (const { source, target } of conversions) {
		assert.ok(source.input, `${source.id} must be readable`);
		assert.ok(target.output, `${target.id} must be writable`);
		assert.notEqual(source.id, target.id);
	}
});

test('conversion addresses are unique and use the names people search for', () => {
	const slugs = conversions.map((conversion) => conversion.slug);
	assert.equal(new Set(slugs).size, slugs.length);
	for (const slug of slugs) assert.match(slug, /^[a-z0-9]+-to-[a-z0-9]+$/);

	assert.equal(findConversion('png-to-jpg')?.target.id, 'jpeg');
	assert.equal(findConversion('png-to-jpeg'), undefined);
	assert.equal(findConversion('png-to-png'), undefined);
	assert.equal(findConversion('png-to-gif'), undefined);
	for (const conversion of conversions) assert.equal(findConversion(conversion.slug), conversion);
});

test('conversion notes warn about what is lost', () => {
	const notes = (slug: string): string => {
		const conversion = findConversion(slug);
		assert.ok(conversion, slug);
		return conversionNotes(conversion).join(' ');
	};
	assert.match(notes('png-to-jpg'), /Transparent areas become white/);
	assert.doesNotMatch(notes('png-to-webp'), /Transparent areas/);
	assert.doesNotMatch(notes('bmp-to-jpg'), /Transparent areas/);
	assert.match(notes('gif-to-png'), /first frame/);
	assert.match(notes('jpg-to-png'), /does not come back/);
	assert.doesNotMatch(notes('bmp-to-png'), /does not come back/);
	assert.match(notes('png-to-avif'), /takes longer/);
	assert.match(notes('png-to-webp'), /quality setting/);
});
