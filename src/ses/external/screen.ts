// 外部マッチ: AI判定を通った組を「外部マッチ」タブに書く前の絞り込み（純関数）。
// 営業が見送ると分かっている組だけを外し、読み取れない値（不明）は通す
import { commuteDistanceOf } from '../commute.js';
import { projectRequiredGender, type Gender } from '../gender.js';
import { extDropLecturer, extMaxCloseRequired, extMaxCommuteMin, extMaxRateGapMan } from '../config.js';
import { extTitleKey } from './select.js';
import type { ProperJudgment, Engineer, Project } from '../../types/index.js';

export const EXT_SCREEN_RULES = ['rateGap', 'lecturer', 'gender', 'weakRequired', 'noBody', 'commute', 'duplicate'] as const;
export type ExtScreenRule = (typeof EXT_SCREEN_RULES)[number];

export interface ExtListed {
  initials: string;
  title: string;
}

export interface ExtScreenInput {
  engineer: Pick<Engineer, 'displayName' | 'desiredRate' | 'nearestStation' | 'residence'>;
  mailText: string;
  project: Pick<Project, 'title' | 'businessFlow' | 'requiredSkills' | 'location' | 'remote' | 'rateMax' | 'rateMin' | 'detail'>;
  checks: ProperJudgment['checks'];
  listed: ExtListed[]; // 今の行・控えの行・この回ですでに載せる組
}

export function extInitials(name: string): string {
  return name.normalize('NFKC').replace(/[^A-Za-z]/g, '').toUpperCase();
}

const TITLE_HEAD = 12;
const TITLE_MIN = 6;

function sameTitle(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length < TITLE_MIN || b.length < TITLE_MIN) return false;
  return a.includes(b.slice(0, TITLE_HEAD)) || b.includes(a.slice(0, TITLE_HEAD));
}

// 送り主が違っても、イニシャル（姓名の順が逆の書き方を含む）と案件名が同じなら同じ組とみなす
export function isListedPair(initials: string, title: string, listed: ExtListed[]): boolean {
  const own = extInitials(initials);
  if (own.length < 2) return false;
  const reversed = [...own].reverse().join('');
  const key = extTitleKey(title);
  return listed.some((x) => {
    const other = extInitials(x.initials);
    return (other === own || other === reversed) && sameTitle(key, extTitleKey(x.title));
  });
}

// タブの値（見出し行つき）→ 重複の照合に使う一覧
export function extListedOf(values: string[][]): ExtListed[] {
  const head = values[0] ?? [];
  const person = head.indexOf('要員');
  const title = head.indexOf('案件名');
  if (person < 0 || title < 0) return [];
  return values.slice(1).map((r) => ({ initials: String(r[person] ?? ''), title: String(r[title] ?? '') }));
}

// 1通に複数の要員がいるメールでは誰の性別か分からないため、片方の語だけがあるときに限る
export function mailGender(text: string): Gender | null {
  const male = text.includes('男性');
  const female = text.includes('女性');
  if (male === female) return null;
  return male ? '男性' : '女性';
}

function bodyOf(detail: string | undefined): string {
  return (detail ?? '').replace(/^一覧のページ: .*(?:\n|$)/, '').trim();
}

export function screenExtPair(x: ExtScreenInput): ExtScreenRule | null {
  const { engineer: e, project: p } = x;
  const rate = p.rateMax ?? p.rateMin;
  const maxGap = extMaxRateGapMan();
  if (maxGap > 0 && typeof rate === 'number' && typeof e.desiredRate === 'number' && Math.abs(rate - e.desiredRate) >= maxGap) return 'rateGap';
  if (extDropLecturer() && p.title.includes('講師')) return 'lecturer';
  const required = projectRequiredGender(p);
  const gender = mailGender(x.mailText);
  if (required && gender && required !== gender) return 'gender';
  if ((x.checks ?? []).filter((k) => k.kind === '必須' && k.status === 'close').length > extMaxCloseRequired()) return 'weakRequired';
  // まとめメールは抜粋が取れないことがあるため、勤務地が読めていれば本文なしとみなさない
  if (!bodyOf(p.detail) && !p.location.trim()) return 'noBody';
  const maxCommute = extMaxCommuteMin();
  const commute = maxCommute > 0 ? commuteDistanceOf(p, [e.nearestStation, e.residence]) : null;
  if (commute && Math.round(commute.minutes) > maxCommute) return 'commute';
  return isListedPair(e.displayName, p.title, x.listed) ? 'duplicate' : null;
}
