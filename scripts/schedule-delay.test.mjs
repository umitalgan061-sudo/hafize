import test from 'node:test';
import assert from 'node:assert/strict';
import { lateMinutes, delayLine } from './schedule-delay.mjs';

test('daily slot: minutes since 01:00 UTC, including from the next day', () => {
  assert.equal(lateMinutes('0 1 * * *', new Date('2026-12-13T14:17:26Z')), 797);
  assert.equal(lateMinutes('0 1 * * *', new Date('2026-12-14T00:30:00Z')), 1410);
  assert.equal(lateMinutes('0 1 * * *', new Date('2026-12-14T01:00:00Z')), 0);
});

test('hour lists and hourly schedules use the latest slot', () => {
  assert.equal(lateMinutes('17 5,17 * * *', new Date('2026-12-13T19:55:23Z')), 158);
  assert.equal(lateMinutes('17 * * * *', new Date('2026-12-14T13:20:00Z')), 3);
  assert.equal(lateMinutes('17 * * * *', new Date('2026-12-14T13:10:00Z')), 53);
});

test('unsupported or missing schedules are not guessed', () => {
  for (const cron of ['', undefined, '*/5 * * * *', '0 1 * * 1', '61 1 * * *', '0 24 * * *']) assert.equal(lateMinutes(cron, new Date()), null);
  assert.match(delayLine('', new Date('2026-12-14T01:00:00Z')).line, /okunamadı/);
});
