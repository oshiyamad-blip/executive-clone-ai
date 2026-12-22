// 「人を探す」: 営業が書いた案件の条件に合う要員を、抽出済みの要員メールから選ぶ（純関数。LLM を使わない）。
// ここで上位だけに絞ってから AI が読むので、案件が増えてもトークンが膨らまない
import { createHash } from 'node:crypto';
import { commuteDistanceOf } from '../commute.js';
import { areaMismatch, engineerNeedsFullRemote } from '../external/hardRules.js';
import { engineerMaxAttend, projectAttend, remoteMismatch } from '../remoteFit.js';
import { skillMatch } from '../pricing.js';
import { parseJstLabel } from '../trial/jstLabel.js';
import type { Engineer, RemoteOption } from '../../types/index.js';

export const FIND_TAB = '人を探す';
export const FIND_HEADER = [
  '状況', '案件名', '必要なスキル', 'あれば良いスキル', '単価の下限(万)', '単価の上限(万)', '年齢の上限', '勤務地', '出社', '開始時期', '人数', 'メモ', '依頼者',
  '受付No', '最後に探した日時', '見つかった人数', 'お知らせ',
];
export const FIND_RESULT_TAB = '人を探す_結果';
export const FIND_RESULT_HEADER = [
  '受付No', '案件名', '要員', 'おすすめ度', '希望単価(万)', '年齢', '経験年数', '主なスキル', '最寄り', '開始', 'おすすめの理由', '確認すること',
  '対応状況', '担当営業', 'メモ', '所属・商流', '営業元会社', '営業元の担当者', '営業元の電話', '営業元のメール', 'ほかの紹介元', '要員メールの件名', '要員メールの受信日時', '追加日時', 'ID',
];
export const FIND_STATUS_OPEN = '募集中';

export interface FindRequest {
  row: number; // シートの行番号（見出しが1行目）
  no: number;
  title: string;
  must: string[];
  want: string[];
  rateMin: number | null;
  rateMax: number;
  ageMax: number | null;
  location: string;
  attend: string;
  start: string;
  headcount: string;
  memo: string;
  lastAt: string;
}

export interface FindNotice {
  row: number;
  text: string;
}

const cellOf = (r: string[], name: string): string => String(r[FIND_HEADER.indexOf(name)] ?? '').trim();

function numberOf(s: string): number | null {
  const m = /\d+(?:\.\d+)?/.exec(s.normalize('NFKC'));
  return m ? Number(m[0]) : null;
}

export function splitSkills(s: string): string[] {
  return [...new Set(s.normalize('NFKC').split(/[、,\n;・]|\s{2,}|\s*\/\s+/).map((x) => x.trim()).filter(Boolean))].slice(0, 15);
}

// 「募集中」の行 → 探す案件。受付No が空なら続きの番号を振る。書き足りない行はお知らせだけ返す
export function parseFindRequests(values: string[][]): { requests: FindRequest[]; notices: FindNotice[] } {
  const body = values.slice(1);
  let next = body.reduce((m, r) => Math.max(m, numberOf(cellOf(r, '受付No')) ?? 0), 0) + 1;
  const requests: FindRequest[] = [];
  const notices: FindNotice[] = [];
  body.forEach((r, i) => {
    if (cellOf(r, '状況') !== FIND_STATUS_OPEN) return;
    const row = i + 2;
    const must = splitSkills(cellOf(r, '必要なスキル'));
    const rateMax = numberOf(cellOf(r, '単価の上限(万)'));
    const lacking = [must.length === 0 ? '必要なスキル' : '', rateMax === null ? '単価の上限' : ''].filter(Boolean);
    if (lacking.length > 0 || rateMax === null) {
      notices.push({ row, text: `${lacking.join('と')}を書いてください（書くと次の回で探します）` });
      return;
    }
    requests.push({
      row, no: numberOf(cellOf(r, '受付No')) ?? next++, title: cellOf(r, '案件名'), must, want: splitSkills(cellOf(r, 'あれば良いスキル')),
      rateMin: numberOf(cellOf(r, '単価の下限(万)')), rateMax, ageMax: numberOf(cellOf(r, '年齢の上限')), location: cellOf(r, '勤務地'), attend: cellOf(r, '出社'),
      start: cellOf(r, '開始時期'), headcount: cellOf(r, '人数'), memo: cellOf(r, 'メモ'), lastAt: cellOf(r, '最後に探した日時'),
    });
  });
  return { requests, notices };
}

// 条件が書き換えられたら、初めて探すときと同じ範囲で探し直すための印
export function requestHash(q: FindRequest): string {
  return createHash('sha256').update(JSON.stringify([q.must, q.want, q.rateMin, q.rateMax, q.ageMax, q.location, q.attend, q.start, q.memo])).digest('hex').slice(0, 12);
}

const squash = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '');

const lettersOf = (name: string): string => [...name.normalize('NFKC').replace(/[^A-Za-z]/g, '').toUpperCase()].sort().join('');

// 同じ人が別の会社・再送のメールで届いても1人とみなすキー。イニシャルの順は問わない
export function personKeyOf(e: Pick<Engineer, 'id' | 'displayName' | 'age' | 'nearestStation' | 'residence'>): string {
  const ini = lettersOf(e.displayName);
  const place = squash(e.nearestStation || e.residence).replace(/駅.*$/, '').replace(/^.*(?:線|都|道|府|県)/, '').slice(-4);
  return ini && place ? `${ini}_${e.age ?? ''}_${place}` : e.id;
}

const REMOTE: Record<string, RemoteOption> = { 常駐: 'none', 一部リモート: 'partial', フルリモート: 'full' };

// 片道の見込み（分）。勤務地が無い・フルリモート・駅が分からないなら null
function commuteMinutesOf(q: Pick<FindRequest, 'location' | 'attend'>, e: Engineer): number | null {
  const remote = REMOTE[q.attend] ?? 'unknown';
  const d = q.location && remote !== 'full' ? commuteDistanceOf({ location: q.location, remote }, [e.nearestStation, e.residence]) : null;
  return d ? Math.round(d.minutes) : null;
}

// 条件に合わない理由。合うか、メールから読み取れないなら null
export function mismatchOf(q: FindRequest, e: Engineer, text: string, maxCommuteMin: number): string | null {
  if (e.status !== 'available' || e.injectionSuspected) return 'status';
  if (e.desiredRate !== null && (e.desiredRate > q.rateMax || (q.rateMin !== null && e.desiredRate < q.rateMin))) return 'rate';
  if (q.ageMax !== null && e.age !== null && e.age > q.ageMax) return 'age';
  const remote = REMOTE[q.attend];
  if (!q.location || !remote || remote === 'full') return null;
  const attend = projectAttend({ remote }, q.memo);
  if (remoteMismatch(engineerMaxAttend(text, e.remoteWish), attend) || (engineerNeedsFullRemote(text) && attend !== 0.5)) return 'remote';
  if (areaMismatch(e, { title: q.title, businessFlow: '', remote, location: q.location }, '')) return 'area';
  const min = commuteMinutesOf(q, e);
  return maxCommuteMin > 0 && min !== null && min > maxCommuteMin ? 'commute' : null;
}

function hitOf(term: string, skills: string[], text: string): number {
  const m = skillMatch([term], skills, { softUnstated: false });
  if (m && m.rate > 0) return m.breakdown.implied.length > 0 ? 2 : 3;
  const t = squash(term);
  // 「java」が「javascript」に当たらないよう、英数字の語は前後が英数字でないときだけ
  if (/^[\x21-\x7e]+$/.test(t)) return new RegExp(`(?<![a-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`).test(text) ? 2 : 0;
  return t.length >= 2 && text.includes(t) ? 2 : 0;
}

// 必要なスキルの半分以上に当たらない人は null
export function scoreOf(q: FindRequest, e: Engineer, text: string): number | null {
  const body = text.normalize('NFKC').toLowerCase();
  const hits = q.must.map((s) => hitOf(s, e.skills, body));
  if (hits.filter((h) => h > 0).length < Math.ceil(q.must.length / 2)) return null;
  const must = hits.reduce((a, b) => a + b, 0) / (q.must.length * 3);
  const want = q.want.length > 0 ? q.want.filter((s) => hitOf(s, e.skills, body) > 0).length / q.want.length : 0;
  const years = Math.min(e.experienceYears ?? 0, 15) / 15;
  // 少し触っただけの人より、件名や先頭のスキルに出る（＝売りにしている）人を前にする
  const front = `${e.replyTarget?.subject ?? ''}\n${e.skills.slice(0, 8).join('\n')}`.normalize('NFKC').toLowerCase();
  const focus = q.must.filter((s) => hitOf(s, e.skills.slice(0, 8), front) > 0).length / q.must.length;
  // 単価・年齢が条件どおりか分からない人は、同じくらい合う人の後ろに回す
  const unknown = (e.desiredRate === null ? 10 : 0) + (q.ageMax !== null && e.age === null ? 3 : 0);
  return Math.max(0, Math.round((must * 55 + focus * 15 + want * 15 + years * 15 - unknown) * 10) / 10);
}

export interface FindSeen {
  hash: string;
  ids: string[]; // AI が読んだ人（見送った人を含む）
  floor: number; // 初回に上限まで埋まったときの最下位の点。次からこれ以下の人は読まない
}

export interface FindCandidate {
  id: string;
  score: number;
  engineer: Engineer;
  others: Engineer[]; // 同じ人のほかの紹介元
}

export interface FindPick {
  candidates: FindCandidate[];
  matched: number;
  excluded: Record<string, number>;
  first: boolean;
}

export function pickCandidates(
  q: FindRequest,
  engineers: Engineer[],
  textOf: (e: Engineer) => string,
  listedIds: Set<string>,
  seen: FindSeen | undefined,
  opts: { limit: number; maxCommuteMin: number },
): FindPick {
  const first = !seen || seen.hash !== requestHash(q) || !q.lastAt;
  const lastMs = parseJstLabel(q.lastAt);
  const excluded: Record<string, number> = {};
  const people = new Map<string, Engineer[]>();
  for (const e of engineers) {
    const why = mismatchOf(q, e, textOf(e), opts.maxCommuteMin);
    if (why) {
      excluded[why] = (excluded[why] ?? 0) + 1;
      continue;
    }
    const k = personKeyOf(e);
    people.set(k, [...(people.get(k) ?? []), e]);
  }
  // イニシャルの読めないメールは、年齢・場所・経験年数が同じ人が1人だけいればその人のもの
  for (const [k, list] of [...people]) {
    const e = list[0];
    if (lettersOf(e.displayName) || e.age === null || e.experienceYears === null) continue;
    const tail = personKeyOf({ ...e, displayName: 'X' }).slice(1);
    const same = [...people].filter(([o, l]) => o !== k && tail.length > 1 && o.endsWith(tail) && l.some((x) => x.experienceYears !== null && Math.abs(x.experienceYears - (e.experienceYears as number)) < 1));
    if (same.length !== 1) continue;
    same[0][1].push(...list);
    people.delete(k);
  }
  const all: FindCandidate[] = [];
  let matched = 0;
  for (const [k, list] of people) {
    const [newest, ...rest] = [...list].sort((a, b) => Number(lettersOf(b.displayName) !== '') - Number(lettersOf(a.displayName) !== '') || b.receivedAt.getTime() - a.receivedAt.getTime());
    const score = scoreOf(q, newest, textOf(newest));
    if (score === null) continue;
    matched += 1;
    const id = `find_${q.no}_${k}`;
    if (listedIds.has(id)) continue;
    if (!first && (seen.ids.includes(id) || score <= seen.floor || (Number.isFinite(lastMs) && newest.receivedAt.getTime() <= lastMs))) continue;
    const others = new Map(rest.filter((e) => e.agentEmail && e.agentEmail !== newest.agentEmail).reverse().map((e) => [e.agentEmail, e]));
    all.push({ id, score, engineer: newest, others: [...others.values()] });
  }
  all.sort((a, b) => b.score - a.score || b.engineer.receivedAt.getTime() - a.engineer.receivedAt.getTime());
  return { candidates: all.slice(0, Math.max(0, opts.limit)), matched, excluded, first };
}

export function nextSeen(q: FindRequest, seen: FindSeen | undefined, pick: FindPick, limit: number): FindSeen {
  const ids = pick.candidates.map((c) => c.id);
  if (!pick.first && seen) return { ...seen, ids: [...new Set([...seen.ids, ...ids])] };
  return { hash: requestHash(q), ids, floor: ids.length >= limit && limit > 0 ? pick.candidates[ids.length - 1].score : 0 };
}

export interface FindJudgment {
  id: string;
  grade: string;
  skills?: string;
  reason?: string;
  confirm?: string;
  phone?: string;
}

const GRADES = ['◎', '○', '△'];

// AI の判定 → 結果タブの行。×・知らない ID・おすすめ度の無いものは載せない
export function resultRowsOf(
  q: Pick<FindRequest, 'no' | 'title' | 'location' | 'attend'>,
  candidates: FindCandidate[],
  judged: FindJudgment[],
  label: (d: Date) => string,
  now: Date,
): Array<Array<string | number>> {
  const byId = new Map(judged.map((j) => [j.id, j]));
  return candidates
    .map((c) => ({ c, j: byId.get(c.id) }))
    .filter((x): x is { c: FindCandidate; j: FindJudgment } => x.j !== undefined && GRADES.includes(x.j.grade))
    .sort((a, b) => GRADES.indexOf(a.j.grade) - GRADES.indexOf(b.j.grade) || b.c.score - a.c.score)
    .map(({ c, j }) => {
      const e = c.engineer;
      const phone = /0\d{1,4}-?\d{1,4}-?\d{3,4}/.exec((j.phone ?? '').normalize('NFKC'))?.[0] ?? '';
      const min = commuteMinutesOf(q, e);
      const confirm = [j.confirm ?? '', min !== null ? `通勤の目安: 片道約${min}分` : ''].filter(Boolean).join('\n');
      const others = c.others.map((o) => `${o.agentCompany} ${o.agentContact} ${o.agentEmail}${o.desiredRate !== null ? `（${o.desiredRate}万）` : ''}`);
      return [
        q.no, q.title, e.displayName, j.grade, e.desiredRate ?? '', e.age ?? '', e.experienceYears ?? '', j.skills || e.skills.slice(0, 10).join('、'), e.nearestStation || e.residence, e.availableDate,
        j.reason ?? '', confirm, '未着手', '', '', e.businessFlow ?? '', e.agentCompany, e.agentContact, phone, e.agentEmail, others.join('\n'), e.replyTarget?.subject ?? '',
        label(e.receivedAt), label(now), c.id,
      ];
    });
}
