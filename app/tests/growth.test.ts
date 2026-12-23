import { MAX_PARTICIPANTS } from '@jeomsimhabui/room-core';
import { afterEach, describe, expect, it, vi } from 'vitest';

const createLink = vi.fn(async ({ path }: { path: string }) => `https://toss.example/${encodeURIComponent(path)}`);
vi.mock('@apps-in-toss/web-framework', () => ({ Share: { createLink } }));

import { pickShareText } from '../src/features/pick/share-text';
import { createAppLink, OG_IMAGE_URL } from '../src/platform/toss';
import { memoryStore } from '../src/storage/kv';
import { loadLastRoom, saveLastRoom } from '../src/storage/records';

afterEach(() => vi.unstubAllGlobals());

describe('지난번처럼 방 만들기', () => {
  it('저장한 인원·모이는 곳을 다시 읽는다', async () => {
    const kv = memoryStore();
    expect(await loadLastRoom(kv)).toBeNull();
    const setup = { title: '팀 점심', meetingText: '1층 로비', others: ['지민', '수아'] };
    await saveLastRoom(setup, kv);
    expect(await loadLastRoom(kv)).toEqual(setup);
  });
  it('손상된 값은 버리고 이름·인원 규칙을 다시 확인한다', async () => {
    const kv = memoryStore();
    await kv.set('last-room.v1', '{깨짐');
    expect(await loadLastRoom(kv)).toBeNull();
    await kv.set('last-room.v1', JSON.stringify({ title: 'a', meetingText: '', others: [1, '  ', ...Array(9).fill('지민')] }));
    const r = await loadLastRoom(kv);
    expect(r!.others).toHaveLength(MAX_PARTICIPANTS - 1);
    expect(r!.others.every((x) => x === '지민')).toBe(true);
  });
});

describe('뽑은 식당 공유', () => {
  it('식당 이름과 앱 링크만 들어간다', () => {
    expect(pickShareText('한솥밥집', 'https://x')).toBe("점심합의 - 같이 정하는 오늘 점심\n오늘 점심 '한솥밥집' 어때요?\nhttps://x");
  });
  it('앱 링크에는 앱 이름과 고정된 공유 그림 말고 아무 값도 넣지 않는다', async () => {
    vi.stubGlobal('window', { ReactNativeWebView: {} });
    await createAppLink();
    expect(createLink).toHaveBeenCalledWith({ path: 'intoss://jeomsimhabui', ogImageUrl: OG_IMAGE_URL });
  });
});
