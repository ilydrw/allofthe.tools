import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ConvertErrorCode } from '../../src/lib/convert/errors.ts';
import { ConverterPool, poolSize, type PoolWorker } from '../../src/lib/convert/pool.ts';
import type { ConvertOptions, ConvertRequest, ConvertResponse } from '../../src/lib/convert/protocol.ts';

const options: ConvertOptions = { target: 'webp', quality: 80 };
const file = (): Blob => new Blob(['pixels']);

/** Stands in for a worker: records what it was sent and answers when the test says so. */
class FakeWorker implements PoolWorker {
	sent: ConvertRequest[] = [];
	stopped = false;
	#listener: ((response: ConvertResponse | null) => void) | undefined;

	send(request: ConvertRequest): void {
		this.sent.push(request);
	}

	listen(listener: (response: ConvertResponse | null) => void): void {
		this.#listener = listener;
	}

	stop(): void {
		this.stopped = true;
	}

	get current(): ConvertRequest {
		const request = this.sent.at(-1);
		assert.ok(request, 'the worker has not been sent anything');
		return request;
	}

	succeed(width = 4): void {
		this.reply({ id: this.current.id, ok: true, blob: new Blob(['converted']), width, height: 3 });
	}

	fail(code: ConvertErrorCode): void {
		this.reply({ id: this.current.id, ok: false, code });
	}

	reply(response: ConvertResponse | null): void {
		this.#listener?.(response);
	}
}

function setUp(size: number): { pool: ConverterPool; workers: FakeWorker[] } {
	const workers: FakeWorker[] = [];
	const pool = new ConverterPool(() => {
		const worker = new FakeWorker();
		workers.push(worker);
		return worker;
	}, size);
	return { pool, workers };
}

test('converts half as many images at once as there are cores, between one and four', () => {
	assert.equal(poolSize(undefined), 1);
	assert.equal(poolSize(Number.NaN), 1);
	assert.equal(poolSize(1), 1);
	assert.equal(poolSize(2), 1);
	assert.equal(poolSize(4), 2);
	assert.equal(poolSize(8), 4);
	assert.equal(poolSize(64), 4);
});

test('runs as many jobs as it has workers and starts the rest in order', async () => {
	const { pool, workers } = setUp(2);
	const first = pool.convert(file(), options);
	const second = pool.convert(file(), options);
	const third = pool.convert(file(), options);

	assert.equal(workers.length, 2, 'never more workers than the pool size');
	assert.deepEqual(workers.map((worker) => worker.current.id), [first.id, second.id]);

	workers[1]?.succeed(20);
	assert.equal((await second.result).width, 20);
	assert.equal(workers[1]?.current.id, third.id, 'the freed worker takes the next job');
	assert.equal(workers.length, 2);

	workers[0]?.succeed(10);
	workers[1]?.succeed(30);
	assert.equal((await first.result).width, 10);
	assert.equal((await third.result).width, 30);
});

test('reports a job as started when a worker takes it, not when it is queued', () => {
	const { pool, workers } = setUp(1);
	const started: string[] = [];
	pool.convert(file(), options, () => started.push('first'));
	pool.convert(file(), options, () => started.push('second'));
	assert.deepEqual(started, ['first']);
	workers[0]?.succeed();
	assert.deepEqual(started, ['first', 'second']);
});

test('passes a worker\'s refusal on and keeps the worker', async () => {
	const { pool, workers } = setUp(1);
	const refused = pool.convert(file(), options);
	const next = pool.convert(file(), options);
	workers[0]?.fail('unreadable');
	await assert.rejects(refused.result, { name: 'ConvertError', code: 'unreadable' });
	assert.equal(workers.length, 1);
	assert.equal(workers[0]?.stopped, false);
	workers[0]?.succeed();
	await next.result;
});

test('replaces a worker whose encoder failed, in case the encoder is left unusable', async () => {
	const { pool, workers } = setUp(1);
	const failed = pool.convert(file(), options);
	const next = pool.convert(file(), options);
	workers[0]?.fail('encode-failed');
	await assert.rejects(failed.result, { code: 'encode-failed' });
	assert.equal(workers[0]?.stopped, true);
	assert.equal(workers.length, 2);
	assert.equal(workers[1]?.current.id, next.id);
	workers[1]?.succeed();
	await next.result;
});

test('fails the job and replaces the worker when a worker crashes', async () => {
	const { pool, workers } = setUp(1);
	const lost = pool.convert(file(), options);
	const next = pool.convert(file(), options);
	workers[0]?.reply(null);
	await assert.rejects(lost.result, { code: 'crashed' });
	assert.equal(workers[0]?.stopped, true);
	assert.equal(workers[1]?.current.id, next.id);
	workers[1]?.succeed();
	await next.result;
});

test('treats an answer for a different job as a crash', async () => {
	const { pool, workers } = setUp(1);
	const job = pool.convert(file(), options);
	workers[0]?.reply({ id: job.id + 100, ok: true, blob: new Blob(), width: 1, height: 1 });
	await assert.rejects(job.result, { code: 'crashed' });
	assert.equal(workers[0]?.stopped, true);
});

test('a cancelled job that was waiting is never sent to a worker', async () => {
	const { pool, workers } = setUp(1);
	const running = pool.convert(file(), options);
	const waiting = pool.convert(file(), options);
	pool.cancel(waiting.id);
	await assert.rejects(waiting.result, { code: 'cancelled' });
	workers[0]?.succeed();
	await running.result;
	assert.equal(workers[0]?.sent.length, 1);
});

test('a cancelled job that was running frees its worker only when the worker finishes', async () => {
	const { pool, workers } = setUp(1);
	const cancelled = pool.convert(file(), options);
	const next = pool.convert(file(), options);
	pool.cancel(cancelled.id);
	await assert.rejects(cancelled.result, { code: 'cancelled' });
	assert.equal(workers[0]?.sent.length, 1, 'the worker is still converting the cancelled image');

	workers[0]?.succeed();
	assert.equal(workers[0]?.current.id, next.id, 'the same worker moves on');
	assert.equal(workers.length, 1);
	workers[0]?.succeed(7);
	assert.equal((await next.result).width, 7);
});

test('cancelling a job that has finished or never existed does nothing', async () => {
	const { pool, workers } = setUp(1);
	const job = pool.convert(file(), options);
	workers[0]?.succeed();
	await job.result;
	pool.cancel(job.id);
	pool.cancel(9999);
	const next = pool.convert(file(), options);
	workers[0]?.succeed();
	await next.result;
});

test('fails everything waiting when a worker cannot be started', async () => {
	const pool = new ConverterPool(() => {
		throw new Error('workers are blocked');
	}, 2);
	const job = pool.convert(file(), options);
	await assert.rejects(job.result, { code: 'crashed' });
});

test('destroying the pool stops its workers and cancels unfinished jobs', async () => {
	const { pool, workers } = setUp(1);
	const running = pool.convert(file(), options);
	const waiting = pool.convert(file(), options);
	pool.destroy();
	await assert.rejects(running.result, { code: 'cancelled' });
	await assert.rejects(waiting.result, { code: 'cancelled' });
	assert.equal(workers[0]?.stopped, true);

	// A message already on its way from a stopped worker must not disturb anything.
	workers[0]?.succeed();
	workers[0]?.reply(null);
});

test('an idle worker that fails is dropped, and one that speaks out of turn is not reused', async () => {
	const { pool, workers } = setUp(1);
	const first = pool.convert(file(), options);
	workers[0]?.succeed();
	await first.result;

	workers[0]?.succeed();
	assert.equal(workers[0]?.stopped, true, 'an answer nobody asked for');

	const second = pool.convert(file(), options);
	assert.equal(workers.length, 2);
	workers[1]?.succeed();
	await second.result;

	workers[1]?.reply(null);
	assert.equal(workers[1]?.stopped, true, 'a failure while idle');
	const third = pool.convert(file(), options);
	assert.equal(workers.length, 3);
	workers[2]?.succeed();
	await third.result;
});

test('cancelling a long media job immediately starts the next file on a clean worker', async () => {
	const { pool, workers } = setUp(1);
	const first = pool.convert(file(), { target: 'webm', quality: 80 });
	const second = pool.convert(file(), options);
	pool.cancel(first.id);
	await assert.rejects(first.result, { code: 'cancelled' });
	assert.equal(workers[0]?.stopped, true);
	assert.equal(workers[1]?.current.id, second.id);
	workers[1]?.succeed();
	await second.result;
});
