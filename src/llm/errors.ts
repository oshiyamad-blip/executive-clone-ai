// LLMの応答が使えない（途中打ち切り・拒否・空）ことを表す型付きエラー。
// 呼び出し側（SESの自動修復）は種類で対処を変える（打ち切りなら出力上限を増やして再試行する等）。
// 文言は固定なので、ログ秘匿モードでもそのまま出してよい（SafeLogError）
import { SafeLogError } from '../ses/redact.js';

export type LlmOutputProblem = 'max_tokens' | 'refusal' | 'empty' | 'schema';

const MESSAGES: Record<LlmOutputProblem, string> = {
  max_tokens: 'LLM応答が出力上限(max_tokens)で途中打ち切りになりました',
  refusal: 'LLMが応答を拒否しました(refusal)',
  empty: 'LLM応答に本文がありませんでした',
  schema: 'LLM応答のJSONが指定の形（スキーマ）に合いませんでした',
};

export class LlmOutputError extends SafeLogError {
  constructor(readonly problem: LlmOutputProblem, readonly model: string) {
    super(`${MESSAGES[problem]}（model: ${model}）`);
    this.name = 'LlmOutputError';
  }
}

// Claude サブスクリプション（LLM_PROVIDER=claude-code）の利用上限（5時間・週次など）に達したことを表す。
// 残高切れと同じく、本番バッチが試運転へ引き継ぐ判断に使う。文言は固定（CLI の出力は含めない）
export class SubscriptionLimitError extends SafeLogError {
  constructor() {
    super('Claude サブスクリプションの利用上限に達しました（上限が戻るまで本番バッチは試運転に引き継ぎます）');
    this.name = 'SubscriptionLimitError';
  }
}

export function isTruncationError(err: unknown): boolean {
  return err instanceof LlmOutputError && err.problem === 'max_tokens';
}

function errorText(err: unknown): string {
  const e = (err ?? {}) as { message?: unknown; error?: unknown };
  let body = '';
  try {
    body = e.error === undefined ? '' : JSON.stringify(e.error);
  } catch {
    body = '';
  }
  return `${typeof e.message === 'string' ? e.message : ''} ${body}`;
}

// モデルを主語にした退役・提供終了の言い回しだけを拾う（「<機能> is not available for model …」「… is deprecated for this model」の
// ような、生きているモデルでの機能・引数の誤りで代替モデルに切り替えない）
const MODEL_RETIRED =
  /\bmodel\b[^.;]{0,80}?\b(?:has been|have been|is|was)\s+(?:now\s+)?(?:deprecated|retired|removed|sunset|discontinued|no longer (?:available|supported))|\bmodel\b[^.;]{0,80}?\b(?:reached|is past|has passed)\s+(?:its\s+)?end[- ]of[- ]life/i;

// モデルそのものが使えない（退役・提供終了・存在しないモデルID）ことを示すAPIエラーか。
// 404 not_found_error は「model: …」を含むときだけ（ファイル・バッチ等の別リソースの404と取り違えない）
export function isModelUnavailableError(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status !== 'number') return false;
  const text = errorText(err);
  if (!/model/i.test(text)) return false;
  if (status === 404) return /not_found_error|not[_ ]found/i.test(text);
  if (status === 400 || status === 410) return MODEL_RETIRED.test(text);
  return false;
}

// Claude API の残高が尽きた（クレジット不足・請求の問題）ことを示すエラーか。
// 残高不足は 400（まれに 402）で返る。429（レート制限）・5xx・応答の形の誤りは含めない
export function isCreditExhausted(err: unknown): boolean {
  if (err instanceof LlmOutputError) return false;
  if (err instanceof SubscriptionLimitError) return true;
  const status = (err as { status?: unknown } | null)?.status;
  if (status !== 400 && status !== 402) return false;
  return /credit balance|billing|purchase credits/i.test(errorText(err));
}

// この実行のどこかの呼び出しで残高切れを見たか。本番バッチが終わりに試運転へ引き継ぐかの判断に使う
let creditExhaustedSeen = false;

export function noteLlmError(err: unknown): void {
  if (isCreditExhausted(err)) creditExhaustedSeen = true;
}

export function creditExhaustedInRun(): boolean {
  return creditExhaustedSeen;
}

export function resetCreditExhausted(): void {
  creditExhaustedSeen = false;
}
