# CLAUDE.md

このリポジトリで作業するAIアシスタント向けのガイドです。

## 概要

**executive-clone-ai** は経営者の思考・意思決定をデジタル化し、
対話型インターフェースで再現するシステムです。

## 技術スタック

- **TypeScript 5.5+**（strict モード、noUnusedLocals/Parameters）
- **Node.js 20+** / ESM（`"type": "module"`）
- **Anthropic SDK** — Claude API でシグナル抽出・ストーリー生成・対話
- **Notion SDK** — シグナルDB・ストーリーDBの読み書き
- テストランナーなし。ビルド確認は `npm run build`（`tsc`）のみ

## コマンド

```bash
npm install       # 依存関係のインストール
npm run setup     # .env.local を生成
npm run build     # TypeScriptビルド確認（変更後は必ず実行）
npm run collect   # データ収集バッチ（日次）
npm run extract   # シグナル抽出バッチ（日次）
npm run analyze   # ストーリー分析バッチ（週次）
npm run chat      # 対話インターフェース起動
```

## アーキテクチャとデータフロー

```
src/collectors/ → src/dedup/ → src/store/ → src/extractors/ → src/analyzers/ → src/interface/
   （収集）        （名寄せ）  （生ログ永続化）（シグナル抽出）  （ストーリー構築）   （対話）
                                                   ↓                 ↓
                                              src/database/      src/database/
                                             （Notion保存）       （Notion保存）
```

- `src/types/index.ts` — すべてのモジュールが共有する型定義（RawLog / Signal / Story / etc.）
- `src/collectors/` — 各ソースのデータ収集。`googleAuth.ts`（SA+DWD共通）/ `slack.ts`
  （search.messages+xoxp）/ `email.ts`・`calendar.ts`・`meeting.ts`（googleapis）/
  `lifelog.ts`（Plaud NotePin S。フォルダ・ドロップ方式で .txt/.md/.srt/.vtt を取り込む）
- `src/dedup/` — 時間帯と内容類似度（Jaccard）による重複ログの名寄せ統合
- `src/store/` — 収集バッチと抽出バッチは別プロセスのため、生ログをローカルJSONに永続化
  （`data/` 配下。処理済みIDも管理。Notion格納前の一時的な受け皿）
- `src/extractors/` — Claude APIでシグナル抽出（構造化出力+adaptive thinking、重要度で足切り）
- `src/analyzers/` — Claude APIでストーリー構築（月単位グループ → 因果関係 → 洞察）
- `src/database/` — Notion API(v5, 2025-09-03)。database_id→data_source_id を解決し、
  レート制限(3req/s)・rich_text≤2000文字分割・children≤100分割をラップ
- `src/ses/pauseGate.ts` — 営業リスト「全体」の A・B で未着手（空も含む）の行が `SES_PAUSE_AB_UNTOUCHED`（50）以上たまったら本番バッチの収集以降を見送り、`SES_RESUME_AB_UNTOUCHED`（25）以下で再開（状態は `_状態` の `pauseGate`、無い構成は `pause-gate.json`。再開した回は新しい順に `SES_RESUME_MAX_MAILS` 通（既定1000。数えられなければ `SES_RESUME_LOOKBACK_HOURS` 時間）のメールだけ読む。試運転は `npm run --silent ses:trial:gate`）
- `src/ses/handoff.ts` — Claude API の残高があるあいだは本番バッチ、尽きたら試運転に引き継ぎ、残高が戻れば本番に戻る（担当は営業リストの隠しタブ `_運用` に `api`/`trial` で持ち合う。`trial-pinned` は人が本番を止めるときの固定で、残高があっても本番は戻らない。残高は最小のリクエスト1回で確かめる。`SES_HANDOFF`＝0 で使わない。試運転は `npm run --silent ses:trial:handoff`）
- `src/ses/level.ts` — 案件と要員のレベル照合（技術ごとの経験年数・工程・立場を別の軸として比べ、最も弱い軸で除外/経験交渉を決める。基本設計が必須の案件は最上流が詳細設計以下の要員を除外し、営業リストでも経歴に基本設計が無い組は C。`PROPER_BASIC_DESIGN_STRICT`、false/0 で無効）
- `src/ses/proper/judge.ts` — プロパー×案件のAI判定（案件の作業内容とスキルシートの経歴を読み比べ、必須ごとの根拠を経歴と機械照合。一般的な語だけの一致は見送り。必須のソフトスキル（人柄・姿勢・勤怠など。`isSoftSkillRequirement`。語学・リーダー経験・技術名を含むものは除く）は、経歴で確かめられなくても優先度や除外に使わず確認事項に回す（印は ※。営業リスト・外部マッチとも）。似た要員（同じ単価・希望、スキルの重なり係数が PROPER_GROUP_SIMILARITY 以上）は代表の判定を経歴で照合し直して使い回す）
- `src/ses/proper/salesList.ts` — 営業に渡すプロパー提案候補リスト（別スプレッドシート。「全体」＋要員別タブ、優先度・対応状況の色分け、人の入力列はIDで引き継ぐ。見送り・クローズの行は次の更新で「クローズ済み」へ移し、見送り理由「募集終了」はその案件の他の要員の行にも及ぶ。候補から外れ入力の無い行は、追加日時から `SALES_KEEP_HOURS`（既定48時間、0で即時）以内なら残し（募集終了・要員が営業中でない・下限より低い行は除く）、それ以降は消す前に「期限切れ」タブへ控え（期限切れタブの行の ID も候補に戻さない）、機械の列「最終更新」「前回優先度」で再判定の変化を示し、試運転と本番で案件IDが変わっても同じメール（要員・営業元メール・件名・受信30分以内）の行を引き継ぐ。案件詳細のメール本文の必須・尚可の行に ○△× を付ける。案件単価が希望より `PROPER_HIGH_RATE_GAP_MAN`（既定15万円、0で無効）以上高く必須に△か年数不足がある組は優先度 C にし（IT未経験×未経験可は対象外）、待機中（稼働可能日が今日以前）の要員で、AI判定が推奨・必須すべて○・単価だけが許容幅内で不足する組は B でなく A にし確認事項に注記（`PROPER_IDLE_PRIORITY`、false/0 で無効）、営業が「ハードルが高い」で見送りやすい型（運用中心の要員×案件名か必須に構築・移行・設計／必須に経験なし×か懸念に「経歴に無い」等／一人称・リーダー・PL・SL の必須が○でない）も C（`PROPER_HURDLE_RULES`、false/0 で無効。IT未経験×未経験可は対象外）、優先度が `SALES_MIN_PRIORITY`（既定 B）より低い候補は載せず、既存の行は候補から外れた行と同じ扱い。再送（別のメール）に引き当たった行は、優先度が上がれば再送に切り替え、同じなら新しいメールを使い、下がる・下限より低いなら今の行のまま残す（同じメールの判定し直しだけ下げる）。同じ営業元会社が少し違う案件名で再送した見送り・クローズ済みの案件（案件名の類似度で判定）は新しい行として戻さない。「ハードルが高い」で見送った案件が別の営業元から場所と必須スキルが同じで届いたものも新しい行として戻さない（`SALES_HURDLE_RESEND_BLOCK`、false/0 で無効）。本文がリンクだけの一覧メール由来の行は案件詳細の先頭に「一覧のページ: URL」の1行を入れる。判定・ラベルは変えない）
- `src/ses/station.ts` / `src/ses/commute.ts` — 駅の表（`src/ses/data/stations.json`。国土交通省 国土数値情報「鉄道データ N02-24」と「行政区域データ N03-20240101」をもとに加工、CC BY 4.0。`node scripts/build-stations.mjs` で作り直す）から、勤務地・最寄駅の文の駅名を引いて都道府県と緯度経度を得る（同名の駅は文の県名→相手に近い候補→関東の順。`normalizePrefecture` が辞書で読めないときの補完にも使う）。常駐・出社のある案件で最寄駅との直線距離が `SES_COMMUTE_FLAG_KM`（既定30km、0で印なし）以上なら、営業リストと外部マッチの確認事項に「通勤: 直線約○km（片道約○分の見込み）」を足す（片道は直線km×`SES_COMMUTE_MIN_PER_KM`、既定1.7分）。**印だけで組は外さない**
- `src/ses/external/` — 外部マッチ（提携先の要員×他社の案件。営業リストの別タブ「外部マッチ」。手順は `docs/ses-trial-runbook.md` の 6.）。`tidy.ts`（`PHASE=ext_tidy`）は、見送り・クローズの行、募集終了になった案件の未着手の行、未着手で人の入力が無いまま追加から `EXT_KEEP_HOURS`（既定72時間、0で期限切れにしない）たった行、同じ案件で `EXT_MAX_PER_PROJECT`（既定3人、0で上限なし。`cap.ts`）を超えた評価の低い行を「外部マッチ_控え」タブへ移す。控えの ID は候補に戻さず、No も使い回さない。`engineerSection.ts` は、1通に複数の要員が載ったメールから本人の部分だけを切り出して経歴の抜粋にする（見つからなければ抜粋なし。別の人の経歴で判定しないため）。`screen.ts`（`ext_final` が行を作る前に当てる）は、単価差（両方の単価が分かる組だけ）・講師・性別の指定・必須の△複数・本文も勤務地も無い・必須スキルも単価も無い（`lacksTerms`。1行広告で案件名の語だけを必須に拾ったものを含む）・通勤90分超・重複（イニシャルの逆順も）の組を載せない（`EXT_MAX_RATE_GAP_MAN`・`EXT_DROP_LECTURER`・`EXT_MAX_CLOSE_REQUIRED`・`EXT_MAX_COMMUTE_MIN`）
- `src/ses/textRate.ts`（文の中の「目安60万」を単価として読む）/ `src/ses/remoteFit.ts`（フルリモート希望の要員と案件の出社の頻度。月1〜2回・初日・緊急時だけの出社は合うとみなす。外部マッチと「人を探す」で外す）/ `src/ses/rowNotes.ts`（確認事項の先頭に付ける注記: 案件の開始が要員の稼働開始の月より早い（営業リスト）・面談の予定日が過ぎた（営業リストと外部マッチ）。既存の行にも毎回付け直す）
- `src/ses/find/find.ts` — 「人を探す」（営業が営業リストの「人を探す」タブに案件を1行で書くと、毎回の試運転が直近 `FIND_LOOKBACK_DAYS`（既定14日）の要員メールから合う人を探し「人を探す_結果」タブへ載せる。手順は `docs/ses-trial-runbook.md` の 6b.）。機械の照合（単価・年齢・通勤・在宅必須・必要なスキル。単価と年齢の不明は外さず後ろへ）で上位だけに絞り、AI は1案件 `FIND_PER_REQUEST`（既定10）人・1回 `FIND_PER_RUN`（既定50）人まで読む。2回目からは前の回の後に届いた人だけを読む（条件を書き換えたら初めから）。営業の入力列には書かず、メールは送らない
- `src/ses/eval/labels.ts` — 判定ラベルの蓄積（AI判定と営業の評価を `SES_LABELS_DIR` にためる。営業の「メモ」列も `memo` として残し、控えの行はメモがあるときだけ11列。足切りの再現率・優先度の妥当率・載せた行のうち提案済以降の割合（一度でも提案済になれば数える）（目標5%、届かなければ「目標未達」）・高単価×必須△の規則で載らなくなる組数は `labelsEval.ts`）
- `src/ses/proper/roster.ts` — 営業用の要員リスト（「要員」タブのサマリ＋「スキルシート_<名前>」タブ。タブ名の区切りの揺れと、イニシャルの順が逆のタブ（要員リストの他の名前に当たらず候補が1つのときだけ）も拾う）から社員を読む（サマリの経験年数が「なし」「未経験」の研修明けは `itInexperienced`。未経験可の案件（`src/ses/inexperienced.ts`）の組だけをAI判定に回し、判定後も必須の不足で見送らず優先度は B まで。`PROPER_INEXPERIENCED_STRICT`）。案件の必須に性別の指定（「女性のみ」「〜歳までの女性」等。`src/ses/gender.ts`）があれば、サマリの性別が合わない社員を組まない（性別不明は通す。`PROPER_GENDER_GATE`、false/0 で無効）。自社社員の照合（`src/ses/ownMatch.ts`）は、案件の開始が要員の稼働開始（今日より前なら今日）から暦で1か月後の同じ日（`PROPER_MAX_START_WAIT_MONTHS`、既定1、0で無効。`PROPER_MAX_START_WAIT_DAYS` を1以上にすれば日数が優先）以降なら組まず（除外数は `startWaitSkipped`。外部要員の突合は変えない）、案件に「地方不可」「首都圏在住」などがあれば（`src/ses/residence.ts`）1都3県の外に住む社員を組まない（住まいの都道府県が不明なら通す。除外数は `metroResidenceSkipped`）
- `src/ses/mailKind.ts` の `isClosedNotice`（募集終了・充足の連絡）は件名の先頭の「本件充足」等・本文の「下記案件ですが充足致しました」等も拾う（後ろ40文字に「追加」「引き続き」「別途」等があれば除外）。本番は抽出せず案件を閉じ、試運転の `harness.ts`（`projectsOf`。prep・外部マッチ）もその案件を候補に入れない
- `src/ses/trial/rawAttach.ts` — 試運転で案件メールの添付（表計算・PDF）を読む CLI（`npm run ses:trial:raw`。Gmail の RAW 取得結果か .eml を本番と同じ解析にかける。本文がリンクだけの案件一覧メールは、本番と同じく HTML を文字にした本文を `body` で返し、試運転の抽出はそれから案件を取り出す。本文がリンクだけの一覧メールは listPageUrl も返す。4万文字を超える添付は本番と同じく4万文字ずつ `textParts` に分け、1通あたり `SES_ATTACHMENT_MAX_PARTS`（既定5）回まで分けて抽出する。本番の `extract.ts` も続きの部を本文の先頭1500文字と一緒に別の回で抽出してまとめる）
- `src/data/executiveProfile.ts` — 経営者プロファイル（価値観・15の意思決定ルール・
  成功/失敗パターン）の単一の真実の源。要件3.3初期設定 / 3.4経営理念プロンプトに対応
- `src/interface/` — Claude APIを使った対話インターフェース（プロファイル＋DBを参照、
  疑似ログ再入力で対話をシグナルDBへ循環）

## 慣習と注意点

- **strict TS**: 未使用のimport/変数/引数を残さないこと — ビルドが失敗する
- **ESMインポート**: パスは必ず `.js` 拡張子を付ける（例: `'./slack.js'`）
- **環境変数ガード**: 未設定でも縮退動作すること — `?? ''` / 早期 `return []` パターンを維持
- **外部APIは try/catch**: `Promise.allSettled` などでエラーを吸収し処理を継続
- **コメント**: WHYが自明でない場合のみ記述
- **言語**: UI・ログ文言は日本語、コード・変数名は英語

## Claude API 利用方針

- モデルは全用途で `claude-opus-4-8`（`@anthropic-ai/sdk` は 0.111+）。
  **例外**: SESマッチング（`src/ses/`）はコスト最適化のため既定で 抽出=Haiku 5.5・
  最終判定/文面生成=Sonnet 5.5（`ANTHROPIC_MODEL_EXTRACT` / `ANTHROPIC_MODEL_MATCH` で変更可）。
  Haiku 4.5 以前は adaptive thinking・effort 非対応のため `src/llm/anthropic.ts` が自動で外す（Haiku 5.5 には付ける）
- `LLM_PROVIDER=claude-code`: サブスク認証（`CLAUDE_CODE_OAUTH_TOKEN`）で Claude Code CLI（`claude -p`）を子プロセスとして呼ぶ
  （`src/llm/claudeCode.ts`。OAuthトークンは Messages API・SDK には使えない。環境変数は許可リストだけ渡し ANTHROPIC_API_KEY は渡さない。
  上限到達は `SubscriptionLimitError`＝残高切れ扱いで試運転へ引き継ぐ）
- **adaptive thinking**（`thinking: { type: 'adaptive' }`）を使う。content 配列には
  thinking ブロックが含まれるため、text は `content[0]` 決め打ちではなく `find` で探す。
  同一モデルでの多ターン継続では content 全体をそのまま履歴に戻す（thinking 維持）
- 抽出・分析は **構造化出力**（`output_config: { format: { type: 'json_schema', schema } }`）
  でJSONパースの信頼性を担保する（正規表現パースは使わない）
- 極秘情報を扱うため、ゼロデータリテンション（ZDR）APIキーの使用を強く推奨

## Git ワークフロー

開発ブランチ: `main`
明確なメッセージでコミットし `git push -u origin main` でプッシュ。
明示的に依頼されない限りプルリクエストは作成しない。
