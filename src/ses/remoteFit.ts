// フルリモートを希望する要員と、案件の出社の頻度が合うか（純関数）。月1〜2回・初日・緊急時だけの出社は合うとみなす。
// 読み取れないものは null（外さない）
import { isFullRemoteLocation } from './prefecture.js';
import type { Project, RemoteOption } from '../types/index.js';

const norm = (s: string): string => s.normalize('NFKC');
const MONTHLY = 0.5; // 週あたりの日数の目安。月1〜2回・初日・緊急時だけの出社

const FULL_REMOTE = /フルリモ(?!ート?\s*(?:不可|NG|×|は不可|はNG|ではな))|完全リモート(?!\s*(?:不可|NG|×))|フル在宅|完全在宅|出社\s*(?:不可|NG)/;
const WEEKLY_ATTEND = /週\s*([1-5])\s*[日回]?\s*(?:[~〜～\-、,.]\s*([1-5])\s*[日回]?)?\s*(?:程度|ほど|以内|まで|くらい)?\s*(?:なら|であれば)?\s*(?:の|は|まで)?\s*(?:出社|出勤|常駐)|(?:出社|出勤|常駐)[^\n。]{0,4}週\s*([1-5])\s*[日回]?\s*(?:[~〜～\-、,.]\s*([1-5]))?/g;
// 出社してもよいという言い方。月1・初日・緊急時などの断りがある行は「たまの出社」なので数えない
const ATTEND_OK = /(?:出社|出勤|常駐)[^\n。]{0,6}(?:可|OK|検討|相談|柔軟|問題な)|リモート併用|一部リモート|ハイブリッド/;
const RARE = /初日|初回|参画時|PC\s*受|緊急|有事|稀|まれ|スポット|必要(?:時|に応じ)|MTG|キャッチアップ|月\s*[1-2一]/i;
// 「フルリモートのみ」「絶対条件」は、同じ行に「相談可」（単価など）があっても譲らない
const STRICT = /フルリモ(?:ート)?[^\n。、()]{0,6}(?:のみ|絶対|必須|限定)/;
const SOFT = /なるべく|できれば|可能であれば|可能なら|優先|不問|問わず|前提(?:では|で)ない|フルリモ(?:ート)?\s*(?:or|または|もしくは|か)/i;

// 要員が出社できる週あたりの日数。フルリモート希望でなければ null
export function engineerMaxAttend(text: string, wish?: RemoteOption): number | null {
  if (wish === 'partial' || wish === 'none') return null;
  const s = norm(text);
  const lines = s.split('\n').filter((l) => /リモ|出社|出勤|常駐|在宅/.test(l));
  if (wish !== 'full' && !lines.some((l) => FULL_REMOTE.test(l))) return null;
  let max = MONTHLY;
  for (const l of lines) {
    const weekly = [...l.matchAll(WEEKLY_ATTEND)];
    for (const m of weekly) max = Math.max(max, ...[m[1], m[2], m[3], m[4]].filter(Boolean).map(Number));
    if (weekly.length > 0) continue;
    if (STRICT.test(l)) continue;
    if (SOFT.test(l) || ((ATTEND_OK.test(l) || /相談可/.test(l)) && !RARE.test(l))) return null;
  }
  return max;
}

export type ProjectAttend = number | 'some';

// 案件が求める週あたりの出社の日数。一部出社で頻度が書かれていなければ 'some'、読み取れなければ null
export function projectAttend(p: Pick<Project, 'remote'> & Partial<Pick<Project, 'location'>>, text: string): ProjectAttend | null {
  const s = norm([p.location ?? '', text].join('\n'));
  const weekly = [...s.matchAll(WEEKLY_ATTEND)].map((m) => Number(m[1] ?? m[3]));
  if (weekly.length > 0) return Math.min(...weekly);
  const remoteDays = /週\s*([1-5])\s*[日回]?\s*(?:程度|ほど)?\s*(?:の|は)?\s*(?:リモート|在宅|テレワーク)/.exec(s);
  if (remoteDays) return Math.max(MONTHLY, 5 - Number(remoteDays[1]));
  if (/月\s*[1-2一]\s*(?:[~〜～\-]\s*2)?\s*[回日]?\s*(?:程度|ほど)?\s*(?:の|は)?\s*(?:出社|出勤)|(?:出社|出勤)[^\n。]{0,4}月\s*[1-2一]|月イチ/.test(s)) return MONTHLY;
  if (p.remote === 'full' || isFullRemoteLocation(p.location ?? '')) return 0;
  if (p.remote === 'none' || /フル出社|完全常駐|毎日出社|出社\s*必須/.test(s)) return 5;
  if (FULL_REMOTE.test(s) || /(?:基本|原則)(?:的に)?(?:は)?\s*(?:リモート|在宅)|(?:リモート|在宅)(?:中心|主体)/.test(s)) return null;
  return p.remote === 'partial' ? 'some' : null;
}

export function remoteMismatch(maxAttend: number | null, attend: ProjectAttend | null): boolean {
  if (maxAttend === null || attend === null) return false;
  return attend === 'some' ? maxAttend < 1 : attend > maxAttend;
}
