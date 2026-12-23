// @vitest-environment jsdom
// 핵심 행동을 화면에서 끝냈을 때 통계 이벤트가 정확한 이름·모양으로 한 번만 나가는지 확인한다(토스 SDK는 흉내).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { log, kv, share } = vi.hoisted(() => {
  window.ReactNativeWebView = {};
  window.scrollTo = () => {};
  return { log: vi.fn<(v: unknown) => Promise<void>>(async () => {}), kv: new Map<string, string>(), share: { createLink: vi.fn<(v: unknown) => Promise<string>>(async () => 'https://toss.test/x'), sendMessage: vi.fn<(v: unknown) => Promise<void>>(async () => {}) } };
});
vi.mock('@apps-in-toss/web-framework', () => ({
  Analytics: { log },
  Storage: { getItem: async (k: string) => kv.get(k) ?? null, setItem: async (k: string, v: string) => void kv.set(k, v), removeItem: async (k: string) => void kv.delete(k) },
  Environment: { initialURL: '' },
  Review: { request: Object.assign(async () => {}, { isSupported: () => false }) },
  Share: share,
  Accuracy: { Balanced: 3 },
  PermissionError: class extends Error {},
  Device: { getLocation: Object.assign(async () => ({ coords: { latitude: 37.5, longitude: 127, accuracy: 10 } }), { getPermission: async () => 'allowed', openPermissionDialog: async () => 'allowed' }) },
}));
const joinRemote = vi.hoisted(() => vi.fn(async () => 'room-1'));
vi.mock('../src/data/room-repo', async (orig) => ({ ...(await orig<object>()), remoteConfigured: () => true, defaultMode: () => 'local', joinRemote }));
vi.mock('../src/data/places-api', async (orig) => ({
  ...(await orig<object>()),
  fetchNearbyPlaces: async () => ({
    status: 'ok', baseDate: '2026-12-01',
    places: [{ place: { id: 'p1', name: '한식당', lat: 37.5, lng: 127, tags: ['korean'], tagSource: 'source', address: '', baseDate: '2026-12-01' }, distanceM: 50, walkMin: 1 }],
  }),
}));

import { createElement } from 'react';
import { RouterProvider } from 'react-router-dom';
import { localRepo } from '../src/data/room-repo';
import { router } from '../src/routes/router';
import { fill, go, mount, tap, until } from './ui';

const event = (name: string) => ({ log_name: name, log_type: 'event', params: {} });
/** 지금까지 나간 행동 이벤트(화면 이벤트 제외) */
const events = () => log.mock.calls.map((c) => c[0] as { log_type: string }).filter((e) => e.log_type === 'event');

let unmount = () => {};
// 여러 곳에서 동시에 처음 부르면 흉내 대신 진짜 SDK가 섞이는 일이 있어 먼저 한 번 불러 둔다.
await import('@apps-in-toss/web-framework');
beforeEach(async () => {
  log.mockClear();
  unmount = await mount(() => createElement(RouterProvider, { router }));
});
afterEach(() => unmount());

it('방 만들기 → 투표 → 결정: room_created·vote_cast·lunch_decided', async () => {
  await go('/create');
  await tap('방 만들고 후보 보기');
  await until(() => events().length, '방 만들기 이벤트');
  expect(events()).toEqual([event('room_created')]);
  const id = await until(() => /#\/room\/([\w-]+)$/.exec(location.hash)?.[1], '방 화면');
  const view = await localRepo.load(id);
  await localRepo.addCandidate(id, view!.meId, { source: 'manual', placeId: null, name: '김밥집', address: null, lat: null, lng: null, tags: [], priceHint: null } as never);
  await localRepo.setStatus(id, 'VOTING');

  await go(`/room/${id}/vote`);
  await tap('투표하기');
  await until(() => events().length >= 2, '투표 이벤트');
  await tap('투표 마감하고 결과 보기');
  await until(() => events().length >= 3, '결정 이벤트');
  expect(events()).toEqual([event('room_created'), event('vote_cast'), event('lunch_decided')]);

  // 결과를 다시 열어도 결정은 한 번만 센다
  await go('/');
  await go(`/room/${id}/result`);
  await until(() => document.body.textContent?.includes('최종 결정'), '결과 화면');
  expect(events()).toHaveLength(3);
});

it('링크로 참여하면 room_joined, 참여에 실패하면 보내지 않는다', async () => {
  joinRemote.mockRejectedValueOnce(new Error('fail'));
  await go('/');
  await go(`/join?t=${'a'.repeat(22)}`);
  await fill('input', '지민');
  await tap('참여하고 내 조건 넣기');
  await until(() => joinRemote.mock.calls.length === 1, '참여 시도');
  expect(events()).toEqual([]);
  await tap('참여하고 내 조건 넣기');
  await until(() => events().length, '참여 이벤트');
  expect(events()).toEqual([event('room_joined')]);
});

it('랜덤으로 뽑아 결정하면 random_decided', async () => {
  await go('/');
  await go('/pick');
  await tap('랜덤으로 뽑기');
  await tap('여기로 결정');
  await until(() => events().length, '결정 이벤트');
  expect(events()).toEqual([event('random_decided')]);
});
