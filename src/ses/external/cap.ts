// 外部マッチ: 同じ案件に載せる人数の上限（純関数）。営業が手を付けた行は先に数えて残し、残りの枠を評価の高い順に使う
import { extMaxPerProject } from '../config.js';
import { isClosingStatus } from '../proper/salesList.js';
import { parseJstLabel } from '../trial/jstLabel.js';
import { extTitleKey } from './select.js';
import { sameTitle } from './screen.js';
import { EXT_HEADER, EXT_STATUS_NEW } from './sheet.js';

export type ExtRow = ReadonlyArray<string | number>;
export const EXT_HUMAN_COLUMNS = ['見送り理由', '担当営業', 'メモ', '精度チェック', '精度メモ'];
const cell = (r: ExtRow, name: string): string => String(r[EXT_HEADER.indexOf(name)] ?? '').trim();

export function isTouchedExtRow(r: ExtRow): boolean {
  const status = cell(r, '対応状況');
  return (status !== '' && status !== EXT_STATUS_NEW) || EXT_HUMAN_COLUMNS.some((n) => cell(r, n) !== '');
}

// 評価の高さ: 優先度 → 必須の△・年数不足が少ない → 尚可の○が多い → 単価差が大きい → 要員メールが新しい
function scoreOf(r: ExtRow): number[] {
  const lines = cell(r, '判定の理由').split('\n');
  const count = (re: RegExp): number => lines.filter((l) => re.test(l)).length;
  const at = parseJstLabel(cell(r, '要員メールの受信日時'));
  return [cell(r, '優先度').startsWith('A') ? 1 : 0, -count(/^△ 必須|^. 必須.*年数/), count(/^○ 尚可/), Number(cell(r, '差(万)')) || 0, Number.isFinite(at) ? at : 0];
}

function better(a: number[], b: number[]): number {
  const i = a.findIndex((x, k) => x !== b[k]);
  return i < 0 ? 0 : b[i] - a[i];
}

const placeKey = (r: ExtRow): string => cell(r, '勤務地').normalize('NFKC').replace(/\s/g, '').slice(0, 4);

// 同じ案件が「の」の有無だけ違う名前で載ると別の案件と数えられ、上限をすり抜けるため
const capTitleKey = (r: ExtRow): string => extTitleKey(cell(r, '案件名')).replace(/の/g, '');

function sameProject(a: ExtRow, b: ExtRow): boolean {
  const pa = placeKey(a);
  const pb = placeKey(b);
  // 「ネットワークエンジニア募集」のような名前は別の案件にも付くので、勤務地が両方あって違えば別とみなす
  return sameTitle(capTitleKey(a), capTitleKey(b)) && !(pa && pb && pa !== pb);
}

// 上限を超えて外す行の番号（rows の添字）
export function overCapRows(rows: ExtRow[], max = extMaxPerProject()): Set<number> {
  const over = new Set<number>();
  if (max <= 0) return over;
  const groups: number[][] = [];
  rows.forEach((r, i) => {
    if (!cell(r, '案件名') || isClosingStatus(cell(r, '対応状況'))) return;
    const g = groups.find((x) => sameProject(rows[x[0]], r));
    if (g) g.push(i);
    else groups.push([i]);
  });
  for (const g of groups) {
    const free = g.filter((i) => !isTouchedExtRow(rows[i]));
    const slots = Math.max(0, max - (g.length - free.length));
    free.sort((a, b) => better(scoreOf(rows[a]), scoreOf(rows[b])) || a - b).slice(slots).forEach((i) => over.add(i));
  }
  return over;
}
