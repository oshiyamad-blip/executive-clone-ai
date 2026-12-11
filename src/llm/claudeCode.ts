import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LlmMessage, GenOptions } from './index.js';
import { supportsEffort, type PdfDocument } from './anthropic.js';
import { recordLlmUsage } from './usage.js';
import { LlmOutputError, SubscriptionLimitError, noteLlmError } from './errors.js';
import { SafeLogError } from '../ses/redact.js';

// Claude Code CLI（claude -p）バックエンド。サブスクリプションの認証（CLAUDE_CODE_OAUTH_TOKEN）で動かす。
// このトークンは Messages API・SDK には使えないため、CLI を子プロセスとして呼ぶ。
// maxTokens / thinking は CLI に対応するフラグが無いので渡さない（モデル側の既定に任せる）。
const DEFAULT_MODEL = process.env.ANTHROPIC_MODEL?.trim() || 'claude-opus-4-8';
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;

// 子プロセスへ渡す環境変数は許可リストだけ。ANTHROPIC_API_KEY があるとサブスクではなく API 課金になり、
// メール本文は信頼できない入力なので、他の鍵（Google・メール等）も渡さない
const ENV_ALLOWLIST = [
  'PATH', 'HOME', 'USER', 'LANG', 'LC_ALL', 'TMPDIR', 'TZ',
  'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy',
  'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CONFIG_DIR',
];

// 文言は固定（プロンプト・メール本文・トークンを含めない）
export class ClaudeCodeError extends SafeLogError {
  constructor(message: string, readonly retryable = false) {
    super(message);
    this.name = 'ClaudeCodeError';
  }
}

const LIMIT_PATTERN = /usage limit|limit reached|rate limit|5-hour|weekly limit|credit balance/i;

function childEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const k of ENV_ALLOWLIST) if (process.env[k] !== undefined) env[k] = process.env[k];
  return env;
}

export function claudeCodeBin(): string {
  return process.env.CLAUDE_CODE_BIN?.trim() || 'claude';
}

interface CliResult {
  is_error?: boolean;
  subtype?: string;
  result?: unknown;
  structured_output?: unknown;
  stop_reason?: string | null;
  api_error_status?: number | null;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
    cache_creation?: { ephemeral_1h_input_tokens?: number };
  };
}

interface RunSpec {
  system: string;
  prompt: string;
  model: string;
  schema?: object;
  documents?: PdfDocument[];
  opts: GenOptions;
}

function runOnce(spec: RunSpec, dir: string, args: string[]): Promise<{ code: number | null; stdout: string }> {
  return new Promise((resolve, reject) => {
    const timeoutMs = spec.opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    let child;
    try {
      child = spawn(claudeCodeBin(), args, { cwd: dir, env: childEnv(), stdio: ['pipe', 'pipe', 'ignore'] });
    } catch {
      reject(new ClaudeCodeError('claude CLI を起動できませんでした', true));
      return;
    }
    const chunks: Buffer[] = [];
    let settled = false;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 5000).unref();
    }, timeoutMs);
    child.stdout.on('data', (c: Buffer) => chunks.push(c));
    child.on('error', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new ClaudeCodeError('claude CLI を起動できませんでした（CLAUDE_CODE_BIN または PATH を確認してください）', true));
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (timedOut) reject(new ClaudeCodeError('claude CLI の応答がタイムアウトしました'));
      else resolve({ code, stdout: Buffer.concat(chunks).toString('utf8') });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(spec.prompt);
  });
}

function parseResult(stdout: string): CliResult | null {
  try {
    const v = JSON.parse(stdout.trim()) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as CliResult) : null;
  } catch {
    return null;
  }
}

async function invoke(spec: RunSpec): Promise<CliResult> {
  const dir = await mkdtemp(join(tmpdir(), 'cc-llm-'));
  try {
    await writeFile(join(dir, 'system.txt'), spec.system, { mode: 0o600 });
    const args = [
      '-p', '--output-format', 'json',
      '--model', spec.model,
      '--system-prompt-file', 'system.txt',
      '--strict-mcp-config', '--no-session-persistence',
      '--setting-sources', '',
    ];
    const docs = spec.documents ?? [];
    if (docs.length > 0) {
      const names: string[] = [];
      for (const [i, d] of docs.entries()) {
        const name = `doc${i + 1}.pdf`;
        await writeFile(join(dir, name), Buffer.from(d.dataBase64, 'base64'), { mode: 0o600 });
        names.push(name);
      }
      args.push('--tools', 'Read', '--allowedTools', ...names.map((n) => `Read(./${n})`));
      spec.prompt += `\n\n（添付資料: 次のPDFファイルを Read ツールで読んでから回答してください: ${names.join('、')}）`;
    } else {
      args.push('--tools', '');
    }
    if (spec.opts.effort && supportsEffort(spec.model)) args.push('--effort', spec.opts.effort);
    if (spec.schema) args.push('--json-schema', JSON.stringify(spec.schema));

    const maxRetries = spec.opts.maxRetries ?? 2;
    for (let attempt = 0; ; attempt++) {
      try {
        const { code, stdout } = await runOnce(spec, dir, args);
        const res = parseResult(stdout);
        const failed = code !== 0 || !res || res.is_error === true;
        if (!failed) return res;
        const text = res && typeof res.result === 'string' ? res.result : '';
        if (LIMIT_PATTERN.test(text) || res?.api_error_status === 429) throw new SubscriptionLimitError();
        const status = res?.api_error_status ? `、HTTP ${res.api_error_status}` : '';
        throw new ClaudeCodeError(`claude CLI がエラーで終了しました（終了コード ${code ?? '不明'}${status}${res?.subtype ? `、${res.subtype}` : ''}）`, true);
      } catch (err) {
        if (err instanceof ClaudeCodeError && err.retryable && attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
          continue;
        }
        throw err;
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// 上限に達したら、この実行の残りの呼び出しは CLI を起動せずに同じエラーにする（上限が戻るまで呼んでも失敗するだけのため。
// 失敗したメールは次の回以降に読み直される）
let limitSeen = false;

export function __resetClaudeCodeLimitForTest(): void {
  limitSeen = false;
}

async function call(spec: RunSpec): Promise<CliResult> {
  if (limitSeen) {
    const err = new SubscriptionLimitError();
    noteLlmError(err);
    throw err;
  }
  try {
    const res = await invoke(spec);
    const u = res.usage;
    if (u) {
      recordLlmUsage(spec.model, u.input_tokens ?? 0, u.output_tokens ?? 0, {
        creation: u.cache_creation_input_tokens,
        creation1h: u.cache_creation?.ephemeral_1h_input_tokens,
        read: u.cache_read_input_tokens,
      });
    }
    return res;
  } catch (err) {
    if (err instanceof SubscriptionLimitError) limitSeen = true;
    noteLlmError(err);
    throw err;
  }
}

function transcript(messages: LlmMessage[]): string {
  if (messages.length === 1 && messages[0].role === 'user') return messages[0].content;
  return messages.map((m) => `【${m.role === 'user' ? 'ユーザー' : 'アシスタント'}】${m.content}`).join('\n\n');
}

export async function claudeCodeText(
  system: string,
  messages: LlmMessage[],
  _maxTokens: number,
  opts: GenOptions = {},
): Promise<string> {
  const model = opts.model ?? DEFAULT_MODEL;
  const res = await call({ system, prompt: transcript(messages), model, opts });
  const answer = typeof res.result === 'string' ? res.result : '';
  if (opts.strict) {
    if (res.stop_reason === 'max_tokens') throw new LlmOutputError('max_tokens', model);
    if (res.stop_reason === 'refusal') throw new LlmOutputError('refusal', model);
    if (!answer.trim()) throw new LlmOutputError('empty', model);
    return answer;
  }
  if (!answer.trim()) {
    return res.stop_reason === 'max_tokens'
      ? '（回答が長くなりすぎて途中で止まりました。質問を分けてお試しください。）'
      : '（うまく回答を生成できませんでした。もう一度お試しください。）';
  }
  return answer;
}

export async function claudeCodeJson(
  system: string,
  user: string,
  schema: object,
  maxTokens: number,
  opts: GenOptions = {},
): Promise<unknown> {
  return claudeCodeJsonWithDocuments(system, user, schema, [], maxTokens, opts);
}

export async function claudeCodeJsonWithDocuments(
  system: string,
  user: string,
  schema: object,
  documents: PdfDocument[],
  _maxTokens: number,
  opts: GenOptions = {},
): Promise<unknown> {
  const model = opts.model ?? DEFAULT_MODEL;
  const res = await call({ system, prompt: user, model, schema, documents, opts });
  if (res.stop_reason === 'max_tokens') throw new LlmOutputError('max_tokens', model);
  if (res.stop_reason === 'refusal') throw new LlmOutputError('refusal', model);
  const out = res.structured_output;
  if (out === undefined || out === null || typeof out !== 'object') throw new LlmOutputError('schema', model);
  return out;
}
