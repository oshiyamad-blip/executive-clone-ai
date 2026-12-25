// 試運転で案件メールの添付（表計算・PDF）を読む CLI。Gmail の get_message(messageFormat=RAW) の結果を、本番と同じ解析にかける。
//   npm run ses:trial:raw -- <入力> <出力ディレクトリ>
// 入力は RAW の保存ファイル（JSON の raw に base64url の MIME）か .eml。出力ディレクトリに次を書く:
//   attach_<入力のファイル名>.json = { attachments: [{ name, kind: 'sheet'|'pdf'|'other', textChars, text?, textParts?, textRest?, textError?, pdfPath? }], messageIdHeaderPresent, body, bodyChars, listPageUrl }
//   text は先頭 40000 文字。長い添付は続きを textParts（40000文字ずつ。本番の抽出と同じ分け方・同じ回数の上限 SES_ATTACHMENT_MAX_PARTS）に入れ、
//   回数の上限で読み残しがあれば textRest: true
//   body は本番と同じ選び方の本文（本文がリンクだけ・スタブのメールは HTML を文字にしたもの）。試運転で本文がリンクだけの案件一覧メールを抽出するのに使う
//   listPageUrl は本文がリンクだけで HTML 側に一覧があるときの一覧ページの URL（無ければ空文字）。案件詳細の先頭に載せる
//   PDF は unpdf で文字にして text に入れる（試運転のコンテナには PDF を画像にする道具が無いため。本番は文字にせず Claude に文書として渡している）。
//   文字にできない PDF（画像だけ・暗号化・壊れている）は text を空にして textError: true。<入力のファイル名>_<番号>.pdf も今までどおり書く
// 標準出力には件数と文字数だけを出す（添付の名前・中身・Message-ID の値は出さない。ファイルの JSON にだけ書く）。
// 実行モード（DEMO_MODE）に左右されないよう、parseAttachments は通さず、本番の parseRawMail と表計算の文字化を直接呼ぶ
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractText, getDocumentProxy } from 'unpdf';
import { attachmentKind } from '../../collectors/email.js';
import { MAX_ATTACHMENT_CHARS, attachmentTextParts, projectExcerpt } from '../extract.js';
import { parseRawMail } from '../mail/xserver.js';
import { spreadsheetBufferToTextIsolated } from '../spreadsheetIsolated.js';

// 試運転の抽出の行に載せる添付の文字の上限（本番の抽出が添付1件で読む上限と同じ。harness の attachmentText も同じ）
export const ATTACH_TEXT_MAX = MAX_ATTACHMENT_CHARS;

export interface RawAttachment {
  name: string;
  kind: 'sheet' | 'pdf' | 'other';
  textChars: number;
  text?: string;
  // 長い添付の続き（text の後ろ。切れ目の行は次の部の先頭から読み直す）
  textParts?: string[];
  textRest?: boolean;
  textError?: boolean;
  pdfPath?: string;
}

export interface RawAttachResult {
  attachments: RawAttachment[];
  messageIdHeaderPresent: boolean;
  // 本番と同じ選び方の本文（text/plain がリンクだけ・スタブなら HTML を文字にしたもの）。抽出の上限（MAX_ATTACHMENT_CHARS）まで
  body: string;
  bodyChars: number;
  // 本文がリンクだけで HTML 側に一覧があるときの一覧ページの URL（無ければ空文字）
  listPageUrl: string;
}

// 案件詳細（p.detail）の後ろに足す添付の文字の上限
export const DETAIL_ATTACH_MAX = 600;

// 試運転の抽出の行（本文の先頭＋添付の文字）→ 案件の材料。本番の抽出と同じく本文の後ろに【添付: 名前】付きで続けたものを抽出の入力にし、
// 案件詳細は本文からの抜粋（excerpt）の後ろに「【添付より】」で DETAIL_ATTACH_MAX 文字まで足す（本番の抜粋は本文だけで、これは試運転だけの扱い）
// pick（案件名の一覧とこの案件の番号）があれば、添付の中のこの案件の部分を案件詳細に使う（分けて読んだ長い一覧の後ろの案件でも、
// 先頭の別の案件の文字にならないように）。見つからなければ添付の先頭
export function attachmentMaterial(
  bodyHead: string,
  excerpt: string,
  attachmentText: string | undefined,
  names: string[] | undefined,
  pick?: { titles: string[]; index: number },
): { body: string; detail: string } {
  const full = attachmentText ?? '';
  const text = full.slice(0, ATTACH_TEXT_MAX);
  if (!text) return { body: bodyHead, detail: excerpt };
  const own = pick && pick.titles.length > 1 ? projectExcerpt(full, pick.titles, pick.index) : '';
  return {
    body: `${bodyHead}\n\n【添付: ${(names ?? [])[0] ?? ''}】\n${text}`,
    detail: `${excerpt}${excerpt ? '\n\n' : ''}【添付より】\n${own || text.slice(0, DETAIL_ATTACH_MAX)}`,
  };
}

// 添付の文字 → 行に載せる形（先頭・続きの部・読み残しの印）
function textFields(text: string): Pick<RawAttachment, 'text' | 'textParts' | 'textRest'> {
  if (!text) return {};
  const { parts, rest } = attachmentTextParts(text);
  return { text: parts[0], ...(parts.length > 1 ? { textParts: parts.slice(1) } : {}), ...(rest ? { textRest: true } : {}) };
}

// RAW の保存ファイル（JSON の raw が base64url の MIME）か、MIME そのもの（.eml）を、MIME のバイト列にする
export function rawMimeOf(file: Buffer): Buffer {
  const head = file.subarray(0, 64).toString('utf8').trimStart();
  if (head.startsWith('{') || head.startsWith('[')) {
    const parsed = JSON.parse(file.toString('utf8')) as unknown;
    const raw = Array.isArray(parsed) ? (parsed[0] as { raw?: unknown } | undefined)?.raw : (parsed as { raw?: unknown }).raw;
    if (typeof raw !== 'string' || raw === '') throw new Error('JSON に raw（base64url の MIME）がありません');
    return Buffer.from(raw, 'base64url');
  }
  return file;
}

// PDF のバイト列 → 文字。文字が取れない（画像だけ・暗号化・壊れている）ときは空文字
export async function pdfBufferToText(data: Buffer): Promise<string> {
  try {
    const pdf = await getDocumentProxy(new Uint8Array(data));
    const { text } = await extractText(pdf, { mergePages: true });
    return text.trim();
  } catch {
    return '';
  }
}

export async function readRawAttachments(file: Buffer, outDir: string, baseName: string): Promise<RawAttachResult> {
  const { mail } = await parseRawMail(rawMimeOf(file), 'trial_raw', new Date());
  const attachments: RawAttachment[] = [];
  let pdfs = 0;
  for (const a of mail.attachments) {
    const kind = attachmentKind(a.filename, a.mimeType);
    const data = a.data ? Buffer.from(a.data, 'base64') : Buffer.alloc(0);
    if (kind === 'xlsx' || kind === 'xls') {
      let text = '';
      try {
        text = await spreadsheetBufferToTextIsolated(data);
      } catch {
        // 解析できない表計算は、文字数0の添付として残す（読めなかったことが分かる）
      }
      attachments.push({ name: a.filename, kind: 'sheet', textChars: text.length, ...textFields(text) });
    } else if (kind === 'pdf') {
      mkdirSync(outDir, { recursive: true });
      pdfs += 1;
      const pdfPath = join(outDir, `${baseName}_${pdfs}.pdf`);
      writeFileSync(pdfPath, data);
      const text = await pdfBufferToText(data);
      attachments.push({ name: a.filename, kind: 'pdf', textChars: text.length, ...(text ? textFields(text) : { textError: true }), pdfPath });
    } else {
      attachments.push({ name: a.filename, kind: 'other', textChars: 0 });
    }
  }
  const body = mail.body ?? '';
  return { attachments, messageIdHeaderPresent: mail.messageIdHeader !== '', body: body.slice(0, ATTACH_TEXT_MAX), bodyChars: body.length, listPageUrl: mail.listPageUrl ?? '' };
}

async function main(): Promise<void> {
  const [input, outDirArg] = process.argv.slice(2);
  if (!input || !outDirArg) {
    console.error('使い方: npm run ses:trial:raw -- <RAWの保存ファイル または .eml> <出力ディレクトリ>');
    process.exitCode = 2;
    return;
  }
  const outDir = resolve(outDirArg);
  const baseName = basename(input).replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9_-]/g, '_') || 'mail';
  const result = await readRawAttachments(readFileSync(input), outDir, baseName);
  mkdirSync(outDir, { recursive: true });
  const outFile = join(outDir, `attach_${baseName}.json`);
  writeFileSync(outFile, JSON.stringify(result, null, 1));
  const count = (k: RawAttachment['kind']) => result.attachments.filter((a) => a.kind === k).length;
  console.log(
    JSON.stringify({
      attachments: result.attachments.length,
      sheets: count('sheet'),
      pdfs: count('pdf'),
      others: count('other'),
      textChars: result.attachments.filter((a) => a.kind === 'sheet').map((a) => a.textChars),
      pdfTextChars: result.attachments.filter((a) => a.kind === 'pdf').map((a) => a.textChars),
      pdfTextErrors: result.attachments.filter((a) => a.textError).length,
      // 分けた添付の部の数（先頭を含む）と、回数の上限で読み残した添付の数
      textPartCounts: result.attachments.filter((a) => a.text).map((a) => 1 + (a.textParts?.length ?? 0)),
      textRest: result.attachments.filter((a) => a.textRest).length,
      messageIdHeaderPresent: result.messageIdHeaderPresent,
      bodyChars: result.bodyChars,
      outFile,
    }),
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`添付の読み取りに失敗しました: ${err instanceof Error ? err.constructor.name : 'Error'}`);
    process.exitCode = 1;
  });
}
