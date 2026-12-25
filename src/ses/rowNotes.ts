// 営業リスト・外部マッチの確認事項に足す、日付から機械で分かる注記（純関数）。
// 日がたつと当てはまるようになるので、既存の行にも毎回付け直せるよう、同じ注記は置き換える
import { jstDateOf, resolveDateText, validIsoDate } from './dates.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE = String.raw`(?:(\d{1,2})\s*(?:月|[\/.])\s*(\d{1,2})\s*日?|(\d{1,2})\s*日|(本日|今日|明日))`;
const WDAY = String.raw`\s*(?:\([月火水木金土日](?:曜日?)?\))?`;
const TIME = String.raw`\s*(?:の?\s*(?:午前|午後|\d{1,2}\s*(?:[:時]\s*\d{0,2}\s*分?))\s*(?:開始|[~〜～]|から|より|に)?)?`;
// 日付 → 面談。「1月~/面談1回」「1/1面談」（面談の回数）は読まない
const DATE_FIRST = new RegExp(String.raw`(?<![\d/])${DATE}${WDAY}${TIME}\s*(?:に|で|の|は)?\s*(?:Web|対面|オンライン|事前|顧客|上位)?\s*面談(?!\s*\d?\s*回)`, 'gi');
const MEETING_FIRST = new RegExp(String.raw`面談(?:予定|実施|設定)?(?:日時|日程|日)?\s*(?:予定)?\s*[:：は]\s*${DATE}`, 'gi');

function nearestDate(month: number | null, day: number, received: Date): string | null {
  const base = jstDateOf(received);
  const y = Number(base.slice(0, 4));
  const m = Number(base.slice(5, 7));
  const at = (yy: number, mm: number): string | null => validIsoDate(`${yy}-${String(mm).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  // 日だけなら受信日以降で最初に来るその日。月日なら受信日に最も近い年
  if (month === null) return [at(y, m), m === 12 ? at(y + 1, 1) : at(y, m + 1)].find((d) => d !== null && d >= base) ?? null;
  const cands = [y - 1, y, y + 1].map((yy) => at(yy, month)).filter((d): d is string => d !== null);
  const dist = (d: string): number => Math.abs(Date.parse(d) - Date.parse(base));
  const best = cands.sort((a, b) => dist(a) - dist(b))[0];
  return best && dist(best) <= 60 * DAY_MS ? best : null;
}

// 件名・本文に書かれた面談の予定日（複数あれば最も遅い日）
export function interviewDateOf(text: string, received: Date): string | null {
  const s = text.normalize('NFKC');
  const out: string[] = [];
  for (const re of [DATE_FIRST, MEETING_FIRST]) {
    for (const m of s.matchAll(re)) {
      if (m[4]) {
        out.push(jstDateOf(new Date(received.getTime() + (m[4] === '明日' ? DAY_MS : 0))));
        continue;
      }
      // 「1/1面談」「1/2面談」は面談の回数
      if (m[1] && Number(m[1]) <= Number(m[2]) && Number(m[2]) <= 3 && /^\d\s*\/\s*\d\s*面談/.test(m[0])) continue;
      // 「面談:2回(1/2弊社、2/2対面)」も回数
      const times = /(\d)\s*回[^\n]{0,25}$/.exec(s.slice(Math.max(0, m.index - 30), m.index));
      if (m[1] && times && Number(m[2]) === Number(times[1]) && Number(m[1]) <= Number(m[2])) continue;
      const d = nearestDate(m[1] ? Number(m[1]) : null, Number(m[2] ?? m[3]), received);
      if (d) out.push(d);
    }
  }
  return out.sort().pop() ?? null;
}

const INTERVIEW_HEAD = '面談予定日（';
const START_HEAD = '開始時期: 案件は';

const monthDay = (iso: string): string => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

export function interviewPassedNote(text: string, received: Date, now: Date): string {
  if (Number.isNaN(received.getTime())) return '';
  const d = interviewDateOf(text, received);
  return d && d < jstDateOf(now) ? `${INTERVIEW_HEAD}${monthDay(d)}）が過ぎている。まだ募集中かを確認` : '';
}

// 案件の開始の月が、要員の稼働開始の月より早い。「1月or2月」「2月開始も相談可」「1月以降」は遅い開始も選べるので付けない
export function startMismatchNote(startText: string, availableFrom: string | null | undefined, received: Date): string {
  if (!availableFrom || Number.isNaN(received.getTime())) return '';
  const t = startText.normalize('NFKC').replace(/\s+/g, '');
  if (/相談|以降|応談|調整|後ろ倒し/.test(t)) return '';
  // 「1月~3月」の後ろは終わりの月
  const starts = t.replace(/[~〜～\-](?:20\d{2}[年/.])?\d{1,2}月?(?:上旬|中旬|下旬|末)?/g, '').split(/または|もしくは|or|OR|、|,|・/);
  const dates = starts.map((x) => resolveDateText(x, received)).filter((d): d is string => d !== null);
  const latest = dates.sort().at(-1);
  if (!latest || latest.slice(0, 7) >= availableFrom.slice(0, 7)) return '';
  const label = /即日|随時|即時|即稼働/.test(t) && dates.length === 1 ? '即日' : `${Number(latest.slice(5, 7))}月`;
  return `${START_HEAD}${label}、要員は${Number(availableFrom.slice(5, 7))}月から。${Number(availableFrom.slice(5, 7))}月からの参画でもよいかを確認`;
}

// 確認事項の先頭に注記を付ける。前に付けた同じ種類の注記は消す（当てはまらなくなれば消える）
export function withRowNotes(cell: string, notes: string[]): string {
  const rest = cell.split('\n').filter((l) => !l.startsWith(INTERVIEW_HEAD) && !l.startsWith(START_HEAD));
  return [...notes, ...rest].filter((l) => l.trim() !== '').join('\n');
}
