import assert from 'node:assert/strict';
import { test } from 'node:test';
import { convertedName, describeSizeChange, formatBytes, uniqueNames } from '../../src/lib/filenames.ts';

test('a converted file keeps its name and takes the new extension', () => {
	assert.equal(convertedName('photo.png', 'webp'), 'photo.webp');
	assert.equal(convertedName('holiday.photo.PNG', 'jpg'), 'holiday.photo.jpg');
	assert.equal(convertedName('scan', 'png'), 'scan.png');
	assert.equal(convertedName('Screenshot 2026-12-29 at 9.41.07 PM.png', 'jpg'), 'Screenshot 2026-12-29 at 9.41.07 PM.jpg');
	assert.equal(convertedName('', 'avif'), 'image.avif');
	assert.equal(convertedName('.hidden', 'png'), '.hidden.png');
});

test('names that would collide in one folder are numbered', () => {
	assert.deepEqual(uniqueNames(['a.webp', 'b.webp']), ['a.webp', 'b.webp']);
	assert.deepEqual(uniqueNames(['a.webp', 'a.webp', 'a.webp']), ['a.webp', 'a (2).webp', 'a (3).webp']);
	assert.deepEqual(uniqueNames(['Photo.webp', 'photo.webp']), ['Photo.webp', 'photo (2).webp'], 'compared without case');
	assert.deepEqual(uniqueNames(['a (2).webp', 'a.webp', 'a.webp']), ['a (2).webp', 'a.webp', 'a (3).webp'], 'skips a number already in use');
	assert.deepEqual(uniqueNames(['scan', 'scan']), ['scan', 'scan (2)']);
	assert.deepEqual(uniqueNames([]), []);

	const many = uniqueNames(['x.png', 'x.png', 'x (2).png', 'X (2).PNG']);
	assert.equal(new Set(many.map((name) => name.toLowerCase())).size, many.length);
});

test('sizes are written the way a file manager writes them', () => {
	assert.equal(formatBytes(0), '0 B');
	assert.equal(formatBytes(1023), '1023 B');
	assert.equal(formatBytes(1024), '1.0 KB');
	assert.equal(formatBytes(831_488), '812 KB');
	assert.equal(formatBytes(2_516_582), '2.4 MB');
	assert.equal(formatBytes(64 * 1024 * 1024), '64 MB');
	assert.equal(formatBytes(3 * 1024 ** 3), '3.0 GB');
	assert.equal(formatBytes(5000 * 1024 ** 3), '5000 GB', 'the largest unit keeps counting');
});

test('a converted file is described against its original', () => {
	assert.equal(describeSizeChange(1000, 130), '87% smaller');
	assert.equal(describeSizeChange(1000, 1120), '12% larger');
	assert.equal(describeSizeChange(1000, 1000), 'same size');
	assert.equal(describeSizeChange(1000, 1004), 'same size', 'a difference that rounds to nothing');
	assert.equal(describeSizeChange(0, 500), '', 'nothing to compare with');
});
