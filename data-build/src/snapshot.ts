// 지난번 전국 수집본(스냅샷) + 그 뒤 바뀐 행 → 새 수집본. 매주 전국을 다시 받지 않기 위한 것(D-058). 순수 함수와 폴더 단위 적용.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { COLUMNS } from './column-map.ts';

export type Row = Record<string, string>;

/** 스냅샷 폴더의 기준 정보. since = 이 날짜(KST) 이후에 바뀐 것은 아직 반영되지 않았을 수 있다(수집을 시작한 날). */
export interface SnapshotMeta { since: string }
export const SNAPSHOT_META = '_snapshot.json';

/** 갱신 배치가 늦게 반영되는 경우까지 덮도록 며칠 겹쳐 받는다. 같은 행을 다시 받아도 결과는 같다. */
export const OVERLAP_DAYS = 3;

export function deltaStart(since: string, overlapDays = OVERLAP_DAYS): string {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(since);
  const t = m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : Number.NaN;
  if (Number.isNaN(t)) throw new Error(`기준일 형식 이상: ${since}`);
  return new Date(t - overlapDays * 86_400_000).toISOString().slice(0, 10).replace(/-/g, '');
}

/** 관리번호별로 가장 나중에 갱신된 행만 남긴다. */
export function latestById(rows: Row[]): Map<string, Row> {
  const byId = new Map<string, Row>();
  for (const row of rows) {
    const prev = byId.get(row[COLUMNS.id]);
    if (!prev || (prev[COLUMNS.updatedAt] ?? '') <= (row[COLUMNS.updatedAt] ?? '')) byId.set(row[COLUMNS.id], row);
  }
  return byId;
}

/** 한 시·도에 적용: 바뀐 행은 모두 빼고, 그중 지금 영업 중이며 이 시·도에 있는 것만 다시 넣는다(폐업·이전 반영). */
export function applyDelta(region: string, base: Row[], delta: Map<string, Row>, openCode: string): Row[] {
  const kept = base.filter((r) => !delta.has(r[COLUMNS.id]));
  const fresh = [...delta.values()].filter((r) => r[COLUMNS.statusCode] === openCode && r[COLUMNS.roadAddress].startsWith(region));
  return [...kept, ...fresh];
}

/** 합친 건수가 API의 전체 영업 중 건수와 이만큼 넘게 다르면 배포하지 않는다. 도로명주소가 빈 행은 원래 받지 않아 0.8% 적은 것이 정상(2026-12-24 실측). */
export const MAX_GAP = 0.02;
export function countProblem(merged: number, before: number, apiOpenTotal: number): string | null {
  if (before > 0 && merged < before * 0.97) return `합친 뒤 ${before} → ${merged}건으로 너무 많이 줄었어요`;
  if (Math.abs(apiOpenTotal - merged) > apiOpenTotal * MAX_GAP) return `합친 ${merged}건이 API의 영업 중 ${apiOpenTotal}건과 ${MAX_GAP * 100}% 넘게 달라요`;
  return null;
}

export function readSnapshotMeta(dir: string): SnapshotMeta {
  const file = join(dir, SNAPSHOT_META);
  if (!existsSync(file)) throw new Error(`${SNAPSHOT_META} 없음: ${dir}`);
  return JSON.parse(readFileSync(file, 'utf8')) as SnapshotMeta;
}

export function writeSnapshotMeta(dir: string, meta: SnapshotMeta): void {
  writeFileSync(join(dir, SNAPSHOT_META), JSON.stringify(meta));
}

/** 폴더의 시·도 파일 전부에 적용한다. 하나라도 없으면 시작하지 않는다. 돌려주는 값은 적용 전후 건수. */
export function mergeDir(dir: string, regions: string[], delta: Map<string, Row>, openCode: string): { before: number; after: number; write: () => void } {
  const missing = regions.filter((r) => !existsSync(join(dir, `${r}.ndjson`)));
  if (missing.length) throw new Error(`스냅샷에 없는 시·도: ${missing.join(', ')}`);
  let before = 0;
  let after = 0;
  const outputs: [string, string][] = [];
  for (const region of regions) {
    const file = join(dir, `${region}.ndjson`);
    const base = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Row);
    const next = applyDelta(region, base, delta, openCode);
    before += base.length;
    after += next.length;
    outputs.push([file, next.map((r) => JSON.stringify(r)).join('\n') + '\n']);
  }
  // 건수 확인이 끝난 뒤에만 쓴다 — 실패하면 폴더는 그대로 남는다
  return { before, after, write: () => outputs.forEach(([file, text]) => writeFileSync(file, text)) };
}
