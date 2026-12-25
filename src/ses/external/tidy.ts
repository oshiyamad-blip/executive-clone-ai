// 外部マッチの片付け（純関数）: 営業が閉じた行・手を付けないまま古くなった行を控えのタブへ移す組を決める
import { parseJstLabel } from '../trial/jstLabel.js';
import { isClosingStatus, maxNoOf, SALES_CLOSED_STATUS, SALES_ENDED_REASON } from '../proper/salesList.js';
import { EXT_HUMAN_COLUMNS, overCapRows } from './cap.js';
import { EXT_HEADER, EXT_STATUS_NEW } from './sheet.js';

export const EXT_ARCHIVE_TAB = '外部マッチ_控え';
export const EXT_ARCHIVE_HEADER: string[] = [...EXT_HEADER, '控えた理由'];

export type ExtTidyReason = '見送り' | 'クローズ' | '期限切れ' | '募集終了' | '人数の上限';

export interface ExtTidyPlan {
  archive: Array<{ row: number; id: string; reason: ExtTidyReason }>;
  counts: Record<ExtTidyReason, number>;
  kept: number;
}

// 同じ案件かは ID の案件の部分で見る（要員ごとに ID の前半が違うため）
function projectKeyOf(id: string): string {
  const at = id.indexOf('_proj_');
  return at >= 0 ? id.slice(at) : '';
}

export function planExtTidy(values: string[][], nowLabel: string, keepHours: number): ExtTidyPlan {
  const plan: ExtTidyPlan = { archive: [], counts: { 見送り: 0, クローズ: 0, 期限切れ: 0, 募集終了: 0, 人数の上限: 0 }, kept: 0 };
  const head = values[0] ?? [];
  const body = values.slice(1);
  const cell = (r: string[], name: string) => String(r[head.indexOf(name)] ?? '').trim();
  const endedProjects = new Set(body.filter((r) => cell(r, '見送り理由') === SALES_ENDED_REASON).map((r) => projectKeyOf(cell(r, 'ID'))));
  endedProjects.delete('');
  const now = parseJstLabel(nowLabel);
  const reasonOf = (r: string[]): ExtTidyReason | null => {
    const status = cell(r, '対応状況');
    if (isClosingStatus(status)) return status === SALES_CLOSED_STATUS ? 'クローズ' : '見送り';
    // 進行中の状況と、読めない状況の行は残す
    if (status !== '' && status !== EXT_STATUS_NEW) return null;
    if (EXT_HUMAN_COLUMNS.some((n) => cell(r, n) !== '')) return null;
    if (endedProjects.has(projectKeyOf(cell(r, 'ID')))) return '募集終了';
    // 追加日時が読めない行は NaN の比較が偽になり残る
    return keepHours > 0 && now - parseJstLabel(cell(r, '追加日時')) >= keepHours * 60 * 60 * 1000 ? '期限切れ' : null;
  };
  const reasons = body.map((r) => (r.every((c) => String(c ?? '').trim() === '') ? null : reasonOf(r)));
  // 片付ける行を除いた残りで人数を数える（列の位置で読むので、見出しが今の並びのときだけ）
  if (EXT_HEADER.every((h, i) => head[i] === h)) {
    const left = body.map((_, i) => i).filter((i) => !reasons[i]);
    for (const k of overCapRows(left.map((i) => body[i]))) reasons[left[k]] = '人数の上限';
  }
  body.forEach((r, i) => {
    if (r.every((c) => String(c ?? '').trim() === '')) return;
    const reason = reasons[i];
    if (!reason) {
      plan.kept += 1;
      return;
    }
    plan.archive.push({ row: i + 2, id: cell(r, 'ID'), reason });
    plan.counts[reason] += 1;
  });
  return plan;
}

export function archiveRowValues(row: string[], reason: ExtTidyReason, nowLabel: string): string[] {
  return [...EXT_HEADER.map((_, i) => String(row[i] ?? '')), `${reason} ${nowLabel}`];
}

// 行を控えへ移しても No を使い回さないよう、控えの No の最大も超える番号にする
export function nextExtNo(sheetNextNo: number, archiveValues: string[][]): number {
  return Math.max(sheetNextNo, maxNoOf(archiveValues) + 1);
}
