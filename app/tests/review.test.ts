import { afterEach, describe, expect, it, vi } from 'vitest';

const log = vi.fn();
vi.mock('@apps-in-toss/web-framework', () => ({ Analytics: { log } }));

import { memoryStore } from '../src/storage/kv';
import { addDecision } from '../src/storage/records';
import { maybeRequestReview, REVIEW_GAP_MS, REVIEW_MAX } from '../src/storage/review';

afterEach(() => {
  vi.unstubAllGlobals();
  log.mockReset();
});

describe('리뷰 요청 제한', () => {
  const api = () => ({ supported: vi.fn(async () => true), request: vi.fn(async () => {}) });
  const T0 = 1_800_000_000_000;

  it('7일 안에는 다시 묻지 않고, 최대 3번까지만 묻는다', async () => {
    const kv = memoryStore();
    const a = api();
    expect(await maybeRequestReview(kv, T0, a)).toBe(true);
    expect(await maybeRequestReview(kv, T0 + REVIEW_GAP_MS - 1, a)).toBe(false);
    for (let i = 1; i < REVIEW_MAX + 2; i++) await maybeRequestReview(kv, T0 + REVIEW_GAP_MS * i, a);
    expect(a.request).toHaveBeenCalledTimes(REVIEW_MAX);
  });
  it('미지원이면 횟수를 쓰지 않는다', async () => {
    const kv = memoryStore();
    const a = api();
    a.supported.mockResolvedValueOnce(false);
    expect(await maybeRequestReview(kv, T0, a)).toBe(false);
    expect(await maybeRequestReview(kv, T0, a)).toBe(true);
  });
  it('기록을 저장하지 못하면 요청하지 않는다', async () => {
    const a = api();
    expect(await maybeRequestReview({ ...memoryStore(), set: async () => {} }, T0, a)).toBe(false);
    expect(a.request).not.toHaveBeenCalled();
  });
  it('요청 실패가 앱으로 번지지 않는다', async () => {
    const a = api();
    a.request.mockRejectedValueOnce(new Error('fail'));
    await expect(maybeRequestReview(memoryStore(), T0, a)).resolves.toBe(false);
  });
  it('동시에 불러도 한 번만 요청한다', async () => {
    const kv = memoryStore();
    const a = api();
    await Promise.all([maybeRequestReview(kv, T0, a), maybeRequestReview(kv, T0, a)]);
    expect(a.request).toHaveBeenCalledTimes(1);
  });
});

describe('결정 기록', () => {
  it('같은 방은 처음 한 번만 새 결정으로 본다', async () => {
    const kv = memoryStore();
    const rec = { roomId: 'r1', roomTitle: 't', placeName: 'p', tags: [], decidedAt: '2026-12-04T00:00:00.000Z' };
    expect(await addDecision(rec, kv)).toBe(true);
    expect(await addDecision(rec, kv)).toBe(false);
  });
});
