// スキル正規化（表記ゆれ吸収・分割・バージョン除去）。抽出・DB読出・同義辞書・プロパー取込の全経路が参照する。
// 1つの記載を複数の技術に分ける（1→N）: 'Java(Spring Boot)' → Java, Spring Boot / 'AWS(EC2/RDS)' → AWS, EC2, RDS。
// 辞書に無い語は正規化した表記のまま残す（未知語は skillStats.ts が件数を数え、辞書を育てる材料にする）。
// 含意（Spring Boot ⇒ Java 等）と否定（Java ≠ JavaScript 等）は skillGraph.ts。
import { impliesSkill, ancestorKeysOf, strongAncestorKeysOf, descendantKeysOf } from './skillGraph.js';

export type SkillCategory = 'skill' | 'role' | 'phase' | 'domain';

// 先頭が正規形、残りが別名（大文字小文字は区別しない。空白・ハイフン・下線・ドットを除いた形でも引く）
const SKILLS: string[][] = [
  // 言語
  ['Java', 'ジャバ', 'jdk', 'java se', 'java ee', 'jakarta ee', 'j2ee'],
  ['JavaScript', 'js', 'ecmascript', 'es6', 'es2015', 'ジャバスクリプト'],
  ['TypeScript', 'ts'],
  ['Python', 'py', 'パイソン'],
  ['C#', 'csharp', 'c sharp', 'cシャープ'],
  ['C++', 'cplusplus', 'cpp', 'vc++', 'visual c++'],
  ['C', 'c言語'],
  ['PHP'],
  ['Ruby', 'ルビー'],
  ['Go', 'golang', 'go言語'],
  ['Kotlin'],
  ['Swift'],
  ['Objective-C', 'objc', 'obj-c'],
  ['Scala'],
  ['Rust'],
  ['R', 'r言語'],
  ['Perl'],
  ['COBOL', 'コボル'],
  ['VB.NET', 'visual basic .net'],
  ['VB', 'visual basic'],
  ['PL/I', 'pl1', 'pl/1'],
  ['VBA', 'excel vba', 'access vba', 'エクセルvba', 'excelマクロ'],
  ['Shell', 'shellscript', 'shell script', 'シェル', 'シェルスクリプト', 'bash'],
  ['PowerShell'],
  ['SQL'],
  ['PL/SQL', 'plsql'],
  ['T-SQL', 'transact-sql'],
  ['HTML', 'html5'],
  ['CSS', 'css3', 'scss', 'sass'],
  ['Dart'],
  ['ABAP'],
  ['Apex'],
  ['Oracle APEX', 'apex(oracle)', 'oracle application express'],
  ['JCL'],
  ['RPG'],
  ['AS/400', 'ibm i', 'iseries'],
  // フレームワーク・ライブラリ
  ['Spring', 'spring framework', 'spring mvc'],
  ['Spring Boot'],
  ['Struts', 'apache struts'],
  ['MyBatis', 'ibatis'],
  ['Hibernate'],
  ['Laravel'],
  ['CakePHP'],
  ['Symfony'],
  ['CodeIgniter'],
  ['Ruby on Rails', 'rails', 'ror'],
  ['Django'],
  ['Flask'],
  ['FastAPI'],
  ['React', 'react.js', 'リアクト'],
  ['React Native'],
  ['Next.js'],
  ['Vue.js', 'vue'],
  ['Nuxt.js', 'nuxt'],
  ['Angular', 'angularjs'],
  ['Svelte', 'sveltekit'],
  ['jQuery'],
  ['Node.js', 'node'],
  ['Express', 'express.js'],
  ['NestJS', 'nest'],
  ['Flutter'],
  ['SwiftUI'],
  ['ASP.NET', 'asp.net core', 'asp.net mvc'],
  ['.NET', 'dotnet', '.net framework', '.net core'],
  ['Unity', 'unity3d'],
  ['Android'],
  ['iOS'],
  ['TensorFlow'],
  ['PyTorch'],
  ['機械学習', 'machine learning', 'ml', 'deep learning', 'ディープラーニング'],
  ['Selenium'],
  // クラウド・データ基盤
  ['AWS', 'amazon web services'],
  ['EC2', 'amazon ec2'],
  ['RDS', 'amazon rds'],
  ['Lambda', 'aws lambda'],
  ['S3', 'amazon s3'],
  ['EKS', 'amazon eks'],
  ['ECS', 'amazon ecs'],
  ['DynamoDB'],
  ['CloudFormation'],
  ['Redshift', 'amazon redshift'],
  ['GCP', 'google cloud', 'google cloud platform'],
  ['GKE'],
  ['BigQuery'],
  ['Azure', 'microsoft azure'],
  ['AKS'],
  ['Snowflake'],
  ['Databricks'],
  ['Airflow', 'apache airflow'],
  ['Firebase'],
  // DB
  ['MySQL'],
  ['PostgreSQL', 'postgres', 'postgre', 'ポスグレ'],
  ['Oracle', 'oracle database', 'oracle db', 'オラクル'],
  ['SQL Server', 'mssql', 'ms sql server', 'microsoft sql server'],
  ['Db2'],
  ['MariaDB'],
  ['MongoDB', 'mongo'],
  ['Redis'],
  ['Elasticsearch'],
  // インフラ・OS・NW・ツール
  ['Linux'],
  ['RHEL', 'red hat', 'red hat enterprise linux'],
  ['CentOS'],
  ['Ubuntu'],
  ['UNIX', 'solaris', 'aix', 'hp-ux'],
  ['Windows Server', 'winserver', 'windowsサーバ', 'windowsサーバー'],
  ['Windows'],
  ['Active Directory', 'ad'],
  ['VMware', 'vsphere', 'esxi'],
  ['Docker'],
  ['Kubernetes', 'k8s'],
  ['OpenShift'],
  ['Terraform'],
  ['Ansible'],
  ['Nginx'],
  ['Apache', 'apache http server', 'httpd'],
  ['Tomcat', 'apache tomcat'],
  ['WebLogic'],
  ['JP1'],
  ['HULFT'],
  ['Zabbix'],
  ['Splunk'],
  ['Datadog'],
  ['Jenkins'],
  ['GitLab CI', 'gitlab ci/cd'],
  ['GitHub Actions'],
  ['CI/CD'],
  ['Git'],
  ['TCP/IP'],
  ['Cisco', 'cisco ios'],
  ['UI/UX'],
  ['Figma'],
  ['JIRA'],
  // SaaS・ERP
  ['Salesforce', 'sfdc', 'セールスフォース'],
  ['LWC', 'lightning web components', 'lightning web component'],
  ['Visualforce'],
  ['SAP', 'sap ecc', 'sap erp'],
  ['SAP FI', 'fi'],
  ['SAP CO', 'co'],
  ['SAP MM', 'mm'],
  ['SAP SD', 'sd'],
  ['SAP PP'],
  ['SAP S/4HANA', 's/4hana', 's4hana', 's4 hana'],
  ['ServiceNow'],
  ['kintone', 'キントーン'],
  ['Power Platform'],
  ['Power Apps'],
  ['Power Automate'],
  ['Power BI'],
  ['Microsoft 365', 'M365', 'Office 365', 'O365', 'Microsoft365'],
  ['Dynamics 365', 'dynamics', 'd365'],
  ['SharePoint'],
  ['Microsoft 365', 'm365', 'office365', 'office 365'],
  ['Tableau'],
  // 9/29の試行で辞書に無かった技術名（案件メールの必須・尚可に複数回出たもの）
  ['GitHub'],
  ['GitHub Copilot', 'copilot'],
  ['Cursor'],
  ['Subversion', 'svn', 'tortoisesvn'],
  ['Redmine'],
  ['Backlog'],
  ['Thymeleaf'],
  ['Grails'],
  ['Groovy'],
  ['Delphi'],
  ['Qt'],
  ['Playwright'],
  ['Kafka', 'apache kafka'],
  ['Keycloak'],
  ['Auth0'],
  ['REST API', 'restful api'],
  ['LLM', '大規模言語モデル'],
  ['RAG'],
  ['LangChain'],
  ['LangGraph'],
  ['Azure OpenAI', 'azure openai service'],
  ['OpenCV'],
  ['CUDA'],
  ['dbt'],
  ['ETL'],
  ['UiPath'],
  ['RPA'],
  ['DataSpider'],
  ['HubSpot'],
  ['Photoshop', 'adobe photoshop'],
  ['Illustrator', 'adobe illustrator'],
  ['Adobe XD'],
  ['IaC', 'infrastructure as code'],
  ['Bicep'],
  ['IAM', 'aws iam'],
  ['VPC', 'amazon vpc'],
  ['CloudWatch', 'amazon cloudwatch'],
  ['CloudFront', 'amazon cloudfront'],
  ['API Gateway', 'amazon api gateway'],
  ['Step Functions', 'stepfunction', 'stepfunctions', 'aws step functions'],
  ['Glue', 'aws glue'],
  ['Kinesis', 'aws kinesis', 'amazon kinesis'],
  ['CodeCommit', 'aws codecommit'],
  ['OCI', 'oracle cloud', 'oracle cloud infrastructure'],
  ['Entra ID', 'azure entra id', 'microsoft entra id', 'azure ad', 'azure active directory'],
  ['Hyper-V'],
  ['Veeam'],
  ['WebSphere', 'websphere application server'],
  ['IBM MQ', 'mq', 'websphere mq'],
  ['CCNA'],
  ['CCNP'],
  ['OSPF'],
  ['DNS'],
  ['VPN'],
  ['WAF'],
  ['SSO', 'シングルサインオン'],
  ['SIEM'],
  ['EDR'],
  ['Fortinet', 'fortigate', 'fortisase'],
  ['Palo Alto', 'paloalto', 'palo alto networks'],
  ['Zscaler'],
  ['F5', 'f5 big-ip', 'big-ip'],
  ['ITIL'],
  ['ITSM'],
  ['CMDB'],
  ['CSIRT'],
  ['IDS/IPS', 'ips', 'ids'],
  ['SASE'],
  ['MFA', '多要素認証'],
  ['MDM'],
  ['Cisco Nexus', 'nexus'],
  ['Slack'],
  ['Box'],
  ['DWH', 'データウェアハウス'],
  ['NetCOBOL'],
  ['GeneXus'],
  ['Cypress'],
  ['MCP', 'model context protocol'],
  ['ChatGPT'],
  ['Claude'],
  ['OpenAI Codex', 'codex'],
  ['Whisper'],
  ['GA4', 'google analytics 4'],
  // 構成の略語（'C/S開発' を C 言語と読まない）
  ['C/S', 'クライアントサーバー', 'クライアントサーバ', 'クラサバ', 'client/server'],
];

const ROLES: string[][] = [
  ['PM', 'プロジェクトマネージャー', 'プロジェクトマネージャ', 'project manager'],
  ['PL', 'プロジェクトリーダー', 'project leader', 'リーダー', 'チームリーダー', 'team leader', 'tl'],
  ['PMO'],
  ['SE', 'システムエンジニア'],
  ['PG', 'プログラマー', 'プログラマ', 'programmer'],
  ['テスター', 'tester', 'テストエンジニア'],
  ['QA', '品質保証', 'qaエンジニア'],
  ['インフラ', 'インフラエンジニア', 'infra', 'infrastructure'],
  ['NW', 'n/w', 'ネットワーク', 'ネットワークエンジニア', 'nwエンジニア', 'network'],
  ['DBA', 'dbエンジニア', 'データベースエンジニア'],
  ['SRE'],
  ['ヘルプデスク', 'help desk', 'helpdesk'],
];

const PHASES: string[][] = [
  ['上流工程', '上流'],
  ['要件定義', '要求定義'],
  ['基本設計', '外部設計', '概要設計'],
  ['詳細設計', '内部設計'],
  ['製造', '実装', 'コーディング', 'プログラミング'],
  ['テスト', '単体テスト', '結合テスト', '総合テスト', 'システムテスト', '試験'],
  ['運用保守', '運用', '保守', '保守運用'],
];

const DOMAINS: string[][] = [
  ['金融', '金融系', '銀行', '銀行系', 'バンキング'],
  ['証券', '証券系'],
  ['保険', '保険系', '生保', '損保', '生命保険', '損害保険'],
  ['公共', '公共系', '官公庁', '自治体'],
  ['EC', 'ecサイト', 'eコマース', 'e-commerce', '通販'],
  ['製造業', 'メーカー'],
  ['物流', '物流系', 'ロジスティクス'],
  ['医療', '医療系', 'ヘルスケア', '電子カルテ'],
  ['通信', '通信系'],
  ['流通', '流通系', '小売'],
];

const GROUPS: Array<[SkillCategory, string[][]]> = [
  ['skill', SKILLS],
  ['role', ROLES],
  ['phase', PHASES],
  ['domain', DOMAINS],
];

// 空白・ハイフン・下線・ドットを除いた照合キー（'Spring-Boot' 'springboot' 'Node JS' を同じ語として引く）
function compactKey(s: string): string {
  return s.toLowerCase().replace(/[\s\-_.]/g, '');
}

const CANONICAL = new Map<string, { name: string; category: SkillCategory }>(); // 小文字の正規形 → 正規形
const ALIAS = new Map<string, string>(); // 小文字の表記 → 正規形
const ALIAS_COMPACT = new Map<string, string>(); // compactKey → 正規形
const DICTIONARY_ISSUES: string[] = []; // 別の正規形が同じ表記・照合キーになった組（辞書の不備。ses:eval:rules で検出）

for (const [category, entries] of GROUPS) {
  for (const [name, ...aliases] of entries) {
    CANONICAL.set(name.toLowerCase(), { name, category });
    for (const form of [name, ...aliases]) {
      const key = form.normalize('NFKC').toLowerCase();
      const prevAlias = ALIAS.get(key);
      if (prevAlias && prevAlias !== name) DICTIONARY_ISSUES.push(`表記 ${key}: ${prevAlias} / ${name}`);
      else ALIAS.set(key, name);
      const compact = compactKey(key);
      const prevCompact = ALIAS_COMPACT.get(compact);
      if (prevCompact && prevCompact !== name) DICTIONARY_ISSUES.push(`照合キー ${compact}: ${prevCompact} / ${name}`);
      else ALIAS_COMPACT.set(compact, name);
    }
  }
}

// 区切り文字を含む正規形・別名（分割の前に保護する）。'C/C++' は保護せず C と C++ に分ける
// 'i/f'（インターフェース）は技術名ではないが、I と F に分けて F を語に残さないよう保護する
const PROTECTED = [...new Set([...ALIAS.keys()].filter((k) => /[\/+&・,;]/.test(k)).concat(['c++', 'notepad++', 'r&d', 'i/f']))].sort(
  (a, b) => b.length - a.length,
);
// 英数字で始まる・終わる保護語は英数字の境界で照合する（'Objective-C/Swift' の 'c/s' を C/S と読まない）
const PROTECTED_RES = PROTECTED.map((term) => {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const head = /^[a-z0-9]/i.test(term) ? '(?<![a-z0-9])' : '';
  const tail = /[a-z0-9]$/i.test(term) ? '(?![a-z0-9])' : '';
  return new RegExp(`${head}${escaped}${tail}`, 'gi');
});

// 2つの技術をつなげて書く慣用表記（分割の前に区切りを入れる）
const REWRITES: Array<[RegExp, string]> = [[/c#\s*\.net(?![a-z])/gi, 'C#/.NET']];

// 保護語・括弧の置き換え先（区切り文字・数字・括弧を含まない私用領域の文字）
const PLACEHOLDER_BASE = 0xe000;
const BRACKET_BASE = 0xe800;
const PLACEHOLDER_CHAR = /[\uE000-\uE7FF]/g;
const BRACKET_CHAR = /[\uE800-\uEFFF]/g;

const BRACKET_GROUP = /[(\[{<【〔「『〈《]([^()\[\]{}<>【】〔〕「」『』〈〉《》]*)[)\]}>】〕」』〉》]/;
const STRAY_BRACKET = /[()\[\]{}<>【】〔〕「」『』〈〉《》]/g;
// 必須の並び（すべて満たす）を分ける区切り。extract は読点・カンマを ';' にして渡す
const CLAUSE_SEP = /[;,、，\n\r]|\s+and\s+|及び|および|並びに/gi;
// 1つの並びの中の技術を分ける区切り（選択肢の語もここで分ける。「いずれか」かどうかは OR_MARK で決める）
const PIECE_SEP = /[\/・|&+~〜\t]|\s+or\s+|又は|または|もしくは|ないし/gi;
// 選択肢（どれか1つで足りる）の印。「Java or C#」「AWS/GCP/Azureのいずれか」
const OR_MARK = /(?:^|[^a-z])or(?:$|[^a-z])|又は|または|もしくは|ないし|いずれか|どれか|どちらか|のうち/i;
// 「等」「など」は例示でもあり、必須の並び（'Java、Spring Boot、AWS等を用いた開発'）の末尾にも付く。
// 互いに代わりになる技術（クラウド・RDB・フロントのFW）だけが並ぶときに限り選択肢とみなす（'AWS・GCP等'）
const WEAK_OR_MARK = /等|など/;
const INTERCHANGEABLE_GROUPS: string[][] = [
  ['AWS', 'GCP', 'Azure'],
  ['Oracle', 'PostgreSQL', 'MySQL', 'SQL Server', 'Db2', 'MariaDB'],
  ['React', 'Vue.js', 'Angular', 'Svelte', 'Next.js', 'Nuxt.js'],
];
// 括弧の中で親の代わりを認める印（'Kotlin(Javaも可)' は Kotlin か Java のどちらか）
const ALT_MARK = /(?:でも|も)(?:可|ok|構いません|よい|良い)/i;
// 尚可（必須ではない）の印。必須スキルの欄に紛れた「AWS（尚可）」を尚可スキルへ移す
const PREFERRED_MARK = /尚可|なお可|歓迎|優遇|望ましい|あれば/;
const REQUIRED_MARK = /必須/;

// 年数・レベル・経験の語（名前には含めない。年数の構造化は後段の施策で扱う）
const LEVEL_PATTERNS: RegExp[] = [
  // 数字の並びの先頭からだけ始め、区切りの前後の空白は1つまで（量指定子が隣り合う形は長い数字・空白の並びで3乗の時間がかかる）
  /(?<!\d)\d+(?:\.\d+)?(?:\s?[~〜\-]\s?(?:\d+(?:\.\d+)?)?)?\s?(?:年|ヶ月|か月|カ月|ヵ月|箇月)(?:以上|程度|前後|未満|以下|半)?/g,
  /(?<!\d)\d+(?:\.\d+)?\s?\+?\s?(?:years?|yrs?)\b/gi,
  /(?:等|など|ほか)(?:[のをでがに].*)?$/, // 'PostgreSQL等のDB' 'AWS等を用いた開発' → 'PostgreSQL' 'AWS'
  /(?:でも|も)(?:可|ok|構いません|よい|良い)$/i, // 'Javaも可' → 'Java'
  /(?:の)?(?:いずれか|どれか|どちらか|のうち)(?:の|で|が)?/g,
  /実務|経験者|経験|以上|程度|レベル|上級|中級|初級|を含む|含む|必須|尚可|なお可|歓迎|優遇|が望ましい|望ましい|あれば/g,
  /(?:での|の|を用いた|を使った|による)(?:開発|実装|構築)\s*$/,
];

// それだけでは技術名にならない語（括弧内の補足等。分割後の要素がこれなら捨てる）
const NOISE = new Set([
  'あり', '有', 'なし', '無', '可', '他', 'その他', '業務', '使用', '利用', '独学', '学習中',
  '読み書き', '少々', '趣味', '個人開発', '年', 'i/f',
]);

// 末尾のバージョン。語幹が辞書にあるときだけ外す（'S3' 'EC2' 'Route53' のように数字まで含めて1つの名前のものを壊さない）
// Python3 C++17 Oracle11g JDK1.8 SQLServer2016（'v' 付きは別に試す。'SQLServer2016' を 'SQLSer'+'ver2016' と読まないため）
const ATTACHED_VERSIONS = [
  /^(.*?[^\d\s.\-_])[\-_]?\d+(?:\.\d+)*(?:\.x)?[a-z]{0,2}\+?$/i,
  /^(.*?[^\d\s.\-_])[\-_]?(?:v|ver\.?)\d+(?:\.\d+)*(?:\.x)?[a-z]{0,2}\+?$/i,
];
const VERSION_WORD = /^(?:(?:v|ver\.?|version)?\d+(?:\.\d+)*(?:\.x)?[a-z]{0,2}\+?|r\d+|sp\d+|update\d+)$/i; // Windows Server 2019 R2
// 語幹が辞書にあるときだけ外す接尾辞（'Java系' 'C++言語' 'テスト工程' 'インフラ構築'）
const DROPPABLE_SUFFIX = /(?:系|言語|工程|業務|構築|開発|から|より|以降)$/;
// 技術名に続く作業の名詞（'AWS環境構築' 'Linuxサーバ構築' 'AWSでのインフラ構築'）。語幹が辞書にあるときだけ外す
const WORK_NOUN = /(?:での|の|で)?(?:環境|基盤|インフラ|サーバー?)$/;
const TRAILING_PARTICLE = /(?:での|の|で)$/;
// 'SE8' 'SE 11' は Java SE（役割の SE と読まない）
const JAVA_SE_VERSION = /^se\s?\d+(?:\.\d+)*$/i;
const VB_VERSION = /^(?:vb|visual\s*basic)\s*[\-_]?\s*(?:v|ver\.?)?\s*(\d+)(?:\.\d+)*$/i;

function lookup(token: string): string | null {
  const key = token.toLowerCase();
  return ALIAS.get(key) ?? ALIAS_COMPACT.get(compactKey(key)) ?? null;
}

// 工程の並び（上流から）。「基本設計〜テスト」のような範囲の記載を、端の2工程ではなく範囲として読む
const PHASE_ORDER = ['要件定義', '基本設計', '詳細設計', '製造', 'テスト', '運用保守'];
const PHASE_ORDER_KEYS = PHASE_ORDER.map((p) => p.toLowerCase());
const RANGE_SEP = /\s*[〜~]\s*/;

function phaseIndex(token: string): number {
  const hit = lookup(token.replace(/工程$/, '').trim());
  return hit ? PHASE_ORDER_KEYS.indexOf(hit.toLowerCase()) : -1;
}

// 「A〜B」の両端が工程なら正規の範囲の表記（上流の工程を先に）。そうでなければ null
function phaseRangeLabel(token: string): string | null {
  const parts = token.split(RANGE_SEP);
  if (parts.length !== 2) return null;
  const a = phaseIndex(parts[0]);
  const b = phaseIndex(parts[1]);
  if (a < 0 || b < 0 || a === b) return null;
  return `${PHASE_ORDER[Math.min(a, b)]}〜${PHASE_ORDER[Math.max(a, b)]}`;
}

function phaseRangeOf(label: string): { start: number; end: number } | null {
  const parts = label.split('〜');
  if (parts.length !== 2) return null;
  const start = PHASE_ORDER.indexOf(parts[0]);
  const end = PHASE_ORDER.indexOf(parts[1]);
  return start >= 0 && end > start ? { start, end } : null;
}

// 本文の中の工程の範囲（分割の前に1語として保護する）。両端は辞書の工程の表記（「工程」の接尾辞も可）
const PHASE_FORMS = [...ALIAS.entries()]
  .filter(([, name]) => PHASE_ORDER.includes(name))
  .map(([form]) => form)
  .sort((a, b) => b.length - a.length)
  .map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const PHASE_RANGE_RE = new RegExp(`(?:${PHASE_FORMS.join('|')})(?:工程)?\\s*[〜~]\\s*(?:${PHASE_FORMS.join('|')})(?:工程)?`, 'gi');

// バージョンを外した語幹は技術のときだけ採る（'SE8' を役割の SE にしない）
function versionStem(stem: string): string | null {
  const hit = lookup(stem);
  return hit && CANONICAL.get(hit.toLowerCase())?.category === 'skill' ? hit : null;
}

function lookupWithoutVersion(token: string): string | null {
  const direct = lookup(token);
  if (direct) return direct;
  if (JAVA_SE_VERSION.test(token)) return 'Java';
  // 'VB2010' 'Visual Basic 2019' 'VB7' は VB.NET（VB 7.0 = .NET 2002 以降）、'VB6' 'VB5' は従来の VB
  const vb = token.match(VB_VERSION);
  if (vb) return Number(vb[1]) >= 7 ? 'VB.NET' : 'VB';
  for (const re of ATTACHED_VERSIONS) {
    const attached = token.match(re);
    const hit = attached ? versionStem(attached[1].trim()) : null;
    if (hit) return hit;
  }
  const words = token.split(' ');
  while (words.length > 1 && VERSION_WORD.test(words[words.length - 1])) {
    words.pop();
    const hit = versionStem(words.join(' '));
    if (hit) return hit;
  }
  return null;
}

// 接尾辞・作業の名詞・助詞を1つずつ外し、語幹が辞書にあればその語（'Linuxサーバ構築' → Linux）
function resolve(token: string): string | null {
  const range = phaseRangeLabel(token);
  if (range) return range;
  const hit = lookupWithoutVersion(token);
  if (hit) return hit;
  let stem = token;
  for (let i = 0; i < 4; i++) {
    let next = stem;
    for (const re of [DROPPABLE_SUFFIX, WORK_NOUN, TRAILING_PARTICLE]) {
      const cut = stem.replace(re, '').trim();
      if (cut && cut !== stem) {
        next = cut;
        break;
      }
    }
    if (next === stem) return null;
    stem = next;
    const found = lookupWithoutVersion(stem);
    if (found) return found;
  }
  return null;
}

function cleanPiece(piece: string): string {
  let s = piece;
  for (const re of LEVEL_PATTERNS) s = s.replace(re, ' ');
  return s
    .replace(/(?:での|の|が|を|で|\s)+$/, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-・:：。*※•●○◆◇■□>]+|[\s\-・:：、。*※]+$/g, '')
    .trim();
}

// 未知語として残す価値があるか（数字・記号だけの語、辞書に無い英字1文字は捨てる。'R' 'C' は辞書にあるので残る）
function keepUnknown(token: string): boolean {
  if (!token || NOISE.has(token.toLowerCase())) return false;
  if (!/\p{L}/u.test(token)) return false;
  return !/^[a-z]$/i.test(token);
}


// 必須・尚可スキルの1要件。members のどれか1つを満たせばその要件を満たす（単一の技術なら1つ）。
// 括弧の補足は、親の具体例（'AWS(EC2/RDS)' 'Oracle(PL/SQL)'。子の経験が親を含意する）か親が辞書に無い総称（'RDB(Oracle/MySQL)'）
// のときだけ親か子のどれかを満たせばよい1要件にする。それ以外の子（'Laravel(PHP)' 'Kotlin(Android)'）は別の要件、
// 業種・役割・工程の補足（'Java(金融系)'）と括弧の中の尚可（'Java(AWS尚可)'）は尚可の要件にする。辞書に無い子（'Java(Stream)'）は
// qualifiers として表記に残すだけで、満たす手段には数えない。選択肢（'Java or C#' 'いずれか'）も1要件にする。
// label は保存・表示する表記で、読み戻して解析し直しても同じ要件になる（'AWS(EC2/RDS)' 'Java / C#（いずれか）'）
export interface SkillRequirement {
  label: string;
  members: string[];
  qualifiers: string[]; // 表記に残す補足（辞書に無い語。満たす手段には数えない）
  preferred: boolean; // 尚可・歓迎の印があった（必須スキルの欄に紛れた尚可を尚可スキルへ移す）
  // 工程の範囲（'基本設計〜テスト'）の記載が含む工程。要員側ではこの工程をすべて経験したとみなす（案件側の members は
  // 範囲の始まりの工程かそれより上流の工程のどれか。上流から担当した人は下流も担える）
  span?: string[];
}

// ラムダ式（Java・C# 等の言語機能）を AWS Lambda と読まない言語
const LAMBDA_EXPRESSION_LANGS = new Set(['java', 'kotlin', 'scala', 'c#', 'c++', 'vb.net']);
const LAMBDA_EXPRESSION = 'Lambda式';

interface ParseContext {
  restore: string[];
  brackets: string[];
  lambdaExpression: boolean;
}

function restoreText(s: string, ctx: ParseContext): string {
  return s.replace(PLACEHOLDER_CHAR, (ch) => ctx.restore[ch.charCodeAt(0) - PLACEHOLDER_BASE] ?? '');
}

function bracketContent(ch: string, ctx: ParseContext): string {
  return ctx.brackets[ch.charCodeAt(0) - BRACKET_BASE] ?? '';
}

// 括弧の中の原文（入れ子の括弧も展開する。括弧の中の印を調べる用）
function bracketText(content: string, ctx: ParseContext): string {
  return restoreText(content.replace(BRACKET_CHAR, (ch) => ` ${bracketText(bracketContent(ch, ctx), ctx)} `), ctx);
}

function resolveOne(piece: string, ctx: ParseContext): string | null {
  const name = resolve(piece) ?? (keepUnknown(piece) ? piece : null);
  if (name === 'Lambda' && ctx.lambdaExpression && !/aws|amazon/i.test(piece)) return LAMBDA_EXPRESSION;
  return name;
}

// 1区切りの記載 → 技術名。全体が辞書に無く、空白で分けた各語がすべて辞書にあれば分ける（'Java SpringBoot' 'Oracle PL/SQL'）
function resolveNames(segment: string, ctx: ParseContext): string[] {
  const piece = cleanPiece(restoreText(segment, ctx));
  if (!piece) return [];
  if (resolve(piece) === null && piece.includes(' ')) {
    const words = piece.split(' ').map((w) => resolve(w));
    if (words.length > 1 && words.every((w): w is string => w !== null) && !foreignProduct(words)) {
      return words.map((w) => (w === 'Lambda' && ctx.lambdaExpression ? LAMBDA_EXPRESSION : w));
    }
  }
  const one = resolveOne(piece, ctx);
  return one ? [one] : [];
}

// 空白で並んだ語に、ほかの語の技術と縁の無い製品（別の製品群を確実に含意する語）が混ざるか。
// 'Oracle APEX' を Oracle と Salesforce の Apex に分けない（'Java SpringBoot' 'Oracle PL/SQL' 'AWS Lambda' は分ける）
function foreignProduct(words: string[]): boolean {
  const keys = words.map((w) => w.toLowerCase());
  const related = (a: string, b: string): boolean => {
    const ancA = ancestorKeysOf(a);
    const ancB = ancestorKeysOf(b);
    return ancA.has(b) || ancB.has(a) || [...ancA].some((x) => ancB.has(x));
  };
  return keys.some(
    (w, i) =>
      w !== 'lambda' &&
      strongAncestorKeysOf(w).size > 0 &&
      keys.some((o, j) => j !== i && descendantKeysOf(o).size > 0 && !related(w, o)),
  );
}

// 括弧・区切りを含む文字列の技術名をすべて取り出す（括弧の中も。順序を保ち重複を除く）
function flatNames(s: string, ctx: ParseContext): string[] {
  const out: string[] = [];
  for (const raw of s.replace(STRAY_BRACKET, ';').split(CLAUSE_SEP)) {
    for (const piece of raw.split(PIECE_SEP)) {
      out.push(
        ...piece.split(BRACKET_CHAR).flatMap((seg) => resolveNames(seg, ctx)),
        ...[...piece.matchAll(BRACKET_CHAR)].flatMap((m) => flatNames(bracketContent(m[0], ctx), ctx)),
      );
    }
  }
  return uniqueCi(out);
}

// 1つの技術の記載（括弧の印を含む）の読み取り結果
interface PieceParts {
  parents: string[]; // 括弧の外の名前
  alts: string[]; // 親の代わりに満たせる子（親が無いときは括弧の中の名前すべて）
  qualifiers: string[]; // 表記に残すだけの子
  orWithParent: boolean; // 「も可」: 親と子のどれか
  required: string[]; // 別の必須要件にする子
  preferred: string[]; // 尚可の要件にする子
}

function classifyChild(parent: string, child: string, forceRequired: boolean, out: PieceParts): void {
  const parentCat = skillCategory(parent);
  const childCat = skillCategory(child);
  // 総称の親（'RDB(Oracle/MySQL)'）の技術の例示は親の代わりにする。技術ではない子（'NWの新規導入(設計/構築/移行)' の
  // 設計・構築）は内容の説明で、親の代わりにならない（設計・構築の経験だけでNWの導入を満たしたことにしない）
  if (parentCat === null) {
    if (childCat === 'skill') out.alts.push(child);
    else out.qualifiers.push(child);
  }
  else if (childCat === null) out.qualifiers.push(child);
  else if (forceRequired) out.required.push(child);
  else if (impliesSkill(child, parent)) out.alts.push(child); // 親の具体例（'AWS(EC2)'）
  else if (impliesSkill(parent, child)) return; // 親から明らか（'Laravel(PHP)' の PHP）
  else if (childCat !== parentCat && childCat !== 'skill') out.preferred.push(child); // 'Java(金融系)' 'PM(金融系)'
  else out.required.push(child); // 'Kotlin(Android)' 'Unity(C#)' '基本設計(Java)'
}

function pieceOf(piece: string, ctx: ParseContext): PieceParts {
  const parents = uniqueCi(piece.split(BRACKET_CHAR).flatMap((seg) => resolveNames(seg, ctx)));
  const parent = parents[0] ?? null;
  const out: PieceParts = { parents, alts: [], qualifiers: [], orWithParent: false, required: [], preferred: [] };
  for (const m of piece.matchAll(BRACKET_CHAR)) {
    const content = bracketContent(m[0], ctx);
    const names = flatNames(content, ctx).filter((n) => !parents.some((p) => p.toLowerCase() === n.toLowerCase()));
    if (names.length === 0) continue;
    const note = bracketText(content, ctx);
    if (PREFERRED_MARK.test(note)) out.preferred.push(...names);
    else if (!parent) out.alts.push(...names);
    else if (ALT_MARK.test(note)) {
      out.alts.push(...names);
      out.orWithParent = true;
    } else for (const n of names) classifyChild(parent, n, REQUIRED_MARK.test(note), out);
  }
  return {
    ...out,
    alts: uniqueCi(out.alts),
    qualifiers: uniqueCi(out.qualifiers),
    required: uniqueCi(out.required),
    preferred: uniqueCi(out.preferred),
  };
}

// 印の判定に使う本文（括弧の中は「（尚可）」「（いずれか）」のように技術名を含まない注記だけを含める。
// 'Java(AWS尚可)' の尚可を Java に掛けないため。括弧の中の尚可は pieceOf が子だけに掛ける）
function markText(s: string, ctx: ParseContext): string {
  return restoreText(
    s.replace(BRACKET_CHAR, (ch) => {
      const content = bracketContent(ch, ctx);
      return flatNames(content, ctx).length === 0 ? ` ${markText(content, ctx)} ` : ' ';
    }),
    ctx,
  );
}

function uniqueCi(names: string[]): string[] {
  const seen = new Set<string>();
  return names.filter((n) => {
    const k = n.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function singleReq(name: string, preferred: boolean): SkillRequirement {
  const range = phaseRangeOf(name);
  if (range) {
    return {
      label: name,
      members: [...PHASE_ORDER.slice(0, range.start + 1).reverse(), '上流工程'],
      qualifiers: [],
      preferred,
      span: PHASE_ORDER.slice(range.start, range.end + 1),
    };
  }
  return { label: name, members: [name], qualifiers: [], preferred };
}

function parentReq(parent: string, parts: PieceParts, preferred: boolean): SkillRequirement {
  if (phaseRangeOf(parent)) return singleReq(parent, preferred);
  if (parts.orWithParent) return anyOfReq([parent, ...parts.alts].map((n) => singleReq(n, preferred)), preferred);
  const kids = uniqueCi([...parts.alts, ...parts.qualifiers]).filter((c) => c.toLowerCase() !== parent.toLowerCase());
  if (kids.length === 0) return singleReq(parent, preferred);
  return { label: `${parent}(${kids.join('/')})`, members: uniqueCi([parent, ...parts.alts]), qualifiers: [...parts.qualifiers], preferred };
}

// 「ITパッケージ製品の導入 / 運用保守（いずれか）」の「運用保守」は「ITパッケージ製品の運用保守」の略。選択肢に「〇〇の…」の
// 記載があれば、工程だけの選択肢にその前置きを付ける（工程の経験だけで、対象の製品・業務の経験を満たしたことにしない）
function withSharedPrefix(reqs: SkillRequirement[]): SkillRequirement[] {
  const isPhase = (l: string) => phaseIndex(l) >= 0 || phaseRangeOf(l) !== null;
  const prefix = reqs.map((r) => r.label).find((l) => !isPhase(l) && /^.{2,}の.+/.test(l))?.match(/^(.*の)/)?.[1];
  if (!prefix) return reqs;
  return reqs.map((r) => (isPhase(r.label) ? { label: `${prefix}${r.label}`, members: [`${prefix}${r.label}`], qualifiers: [], preferred: r.preferred } : r));
}

function anyOfReq(given: SkillRequirement[], preferred: boolean): SkillRequirement {
  const reqs = withSharedPrefix(given);
  const members = uniqueCi(reqs.flatMap((r) => r.members));
  if (reqs.length === 1) return { ...reqs[0], preferred };
  if (members.length === 1) return singleReq(members[0], preferred);
  return {
    label: `${reqs.map((r) => r.label).join(' / ')}（いずれか）`,
    members,
    qualifiers: uniqueCi(reqs.flatMap((r) => r.qualifiers)),
    preferred,
    ...(reqs.some((r) => r.span) ? { span: uniqueCi(reqs.flatMap((r) => r.span ?? r.members)) } : {}),
  };
}

function uniqueReqs(reqs: SkillRequirement[]): SkillRequirement[] {
  const seen = new Set<string>();
  return reqs.filter((r) => {
    const k = r.label.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// 要件がすべて同じ「互いに代わりになる」群の技術か（その具体例を含む。'AWS(EC2)' はクラウド）
function interchangeable(reqs: SkillRequirement[]): boolean {
  const members = reqs.flatMap((r) => r.members);
  return INTERCHANGEABLE_GROUPS.some((group) =>
    members.every((m) => group.some((g) => g.toLowerCase() === m.toLowerCase() || impliesSkill(m, g))),
  );
}

// 要件がすべて同じ「互いに代わりになる」群の技術そのものか（具体例・括弧の補足を含まない。'AWS/Azure' 'Oracle/PostgreSQL'）。
// 印の無い「/」の並びでも、競合するクラウド・RDB・フロントのFWはどれか1つの環境を指すため選択肢とみなす
// （'Oracle/PL/SQL' 'Java/Spring' は両方の経験を求める並びのまま）
function interchangeableDirect(reqs: SkillRequirement[]): boolean {
  if (reqs.some((r) => r.members.length !== 1 || r.qualifiers.length > 0)) return false;
  const members = reqs.map((r) => r.members[0].toLowerCase());
  return INTERCHANGEABLE_GROUPS.some((group) => members.every((m) => group.some((g) => g.toLowerCase() === m)));
}

function parseWith(text: string, lambdaExpression: boolean): SkillRequirement[] {
  const ctx: ParseContext = { restore: [], brackets: [], lambdaExpression };
  let s = REWRITES.reduce((acc, [re, to]) => acc.replace(re, to), text);
  // 工程の範囲は区切りの「〜」で分けず1語にする（範囲の途中の工程を落とさない）
  s = s.replace(PHASE_RANGE_RE, (hit) => {
    const label = phaseRangeLabel(hit);
    if (!label || ctx.restore.length >= BRACKET_BASE - PLACEHOLDER_BASE) return hit;
    ctx.restore.push(label);
    return String.fromCharCode(PLACEHOLDER_BASE + ctx.restore.length - 1);
  });
  for (const re of PROTECTED_RES) {
    s = s.replace(re, (hit) => {
      if (ctx.restore.length >= BRACKET_BASE - PLACEHOLDER_BASE) return hit;
      ctx.restore.push(hit);
      return String.fromCharCode(PLACEHOLDER_BASE + ctx.restore.length - 1);
    });
  }
  // 括弧は内側から印に置き換える（印の位置で親と子を対応付ける）
  for (let m = s.match(BRACKET_GROUP); m && m.index !== undefined && ctx.brackets.length < 0x800; m = s.match(BRACKET_GROUP)) {
    ctx.brackets.push(m[1]);
    s = `${s.slice(0, m.index)}${String.fromCharCode(BRACKET_BASE + ctx.brackets.length - 1)}${s.slice(m.index + m[0].length)}`;
  }
  s = s.replace(STRAY_BRACKET, ';');

  const out: SkillRequirement[] = [];
  const extra: SkillRequirement[] = []; // 括弧の子から分けた要件（選択肢にはまとめない）
  let itemAnyOf = false;
  let itemWeakAnyOf = false;
  for (const clause of s.split(CLAUSE_SEP)) {
    const clauseMarks = markText(clause, ctx);
    const clausePreferred = PREFERRED_MARK.test(clauseMarks);
    const strongOr = OR_MARK.test(clauseMarks);
    const reqs: SkillRequirement[] = [];
    const clauseExtra: SkillRequirement[] = [];
    let explicitRequired = false;
    for (const piece of clause.split(PIECE_SEP)) {
      const parts = pieceOf(piece, ctx);
      const pieceRequired = REQUIRED_MARK.test(markText(piece, ctx));
      if (pieceRequired) explicitRequired = true;
      const preferred = clausePreferred && !pieceRequired;
      if (parts.parents.length === 0) reqs.push(...parts.alts.map((c) => singleReq(c, preferred)));
      else {
        reqs.push(parentReq(parts.parents[0], parts, preferred));
        reqs.push(...parts.parents.slice(1).map((n) => singleReq(n, preferred)));
      }
      // 選択肢の並びの中の子（'Kotlin(Android) or Swift(iOS)' の Android）は必須にしない
      clauseExtra.push(...parts.required.map((n) => singleReq(n, preferred || strongOr)), ...parts.preferred.map((n) => singleReq(n, true)));
    }
    extra.push(...clauseExtra);
    const unique = uniqueReqs(reqs);
    if (unique.length === 0) continue;
    const weakOr = !strongOr && WEAK_OR_MARK.test(clauseMarks);
    if (strongOr || (unique.length >= 2 && ((weakOr && interchangeable(unique)) || interchangeableDirect(unique)))) {
      // 並びの中に選択肢があればその並びを1要件に。1語だけの並び（'AWS、GCP、Azureのいずれか' の最後）なら項目全体を1要件にする
      if (unique.length >= 2) out.push(anyOfReq(unique, clausePreferred && !explicitRequired));
      else {
        itemAnyOf = true;
        out.push(...unique);
      }
    } else {
      if (weakOr && unique.length === 1) itemWeakAnyOf = true;
      out.push(...unique);
    }
  }
  const reqs = uniqueReqs(out);
  const tail = uniqueReqs(extra);
  const required = reqs.filter((r) => !r.preferred);
  const preferred = reqs.filter((r) => r.preferred);
  const merge = (list: SkillRequirement[]) =>
    itemAnyOf || (itemWeakAnyOf && interchangeable(list)) ? (list.length > 0 ? [anyOfReq(list, list[0].preferred)] : []) : list;
  if ((!itemAnyOf && !itemWeakAnyOf) || reqs.length < 2) return uniqueReqs([...reqs, ...tail]);
  return uniqueReqs([...merge(required), ...merge(preferred), ...tail]);
}

// 1つの記載として読む文字数の上限（スキルの1項目。長い値は貼り付けの塊等で、技術名の読み取りに要らない）
export const SKILL_ITEM_MAX_CHARS = 500;

// 空白の並びを1文字にする（改行を含む並びは改行、それ以外は空白）。U+2028・U+FEFF・\f 等も含めてここで畳み、
// 以降の区切り・年数の正規表現に長い空白の並びを渡さない（空白の並びで2乗・3乗の時間がかかる形を避ける）
export function collapseWhitespace(s: string): string {
  return s.replace(/\s+/g, (ws) => (/[\n\r\u2028\u2029\u0085]/.test(ws) ? '\n' : ' '));
}

function parseUncached(raw: string): SkillRequirement[] {
  // 丸数字は NFKC で数字になり語に付いてしまうため、先に区切りにする
  const text = collapseWhitespace(raw.slice(0, SKILL_ITEM_MAX_CHARS).replace(/[①-⑳]/g, ' / ').normalize('NFKC')).trim();
  if (!text) return [];
  const whole = resolve(text);
  if (whole) return [singleReq(whole, false)];
  const reqs = parseWith(text, false);
  // 'Java8(Stream/Lambda)' の Lambda はラムダ式（AWS の文脈が無く、ラムダ式のある言語と並ぶとき）
  const names = reqs.flatMap((r) => [...r.members, ...r.qualifiers]);
  if (lambdaIsExpression(names, text)) return parseWith(text, true);
  return reqs;
}

// Lambda をラムダ式と読むか（AWS・Amazon の記載や AWS を含意する技術が無く、ラムダ式のある言語と並ぶとき）
function lambdaIsExpression(names: string[], text: string): boolean {
  const keys = new Set(names.map((m) => m.toLowerCase()));
  if (!keys.has('lambda') || /aws|amazon/i.test(text)) return false;
  const awsContext = [...keys].some((m) => m !== 'lambda' && (m === 'aws' || impliesSkill(m, 'AWS')));
  return !awsContext && [...keys].some((m) => LAMBDA_EXPRESSION_LANGS.has(m));
}

const reqCache = new Map<string, SkillRequirement[]>();
const TOKEN_CACHE_MAX = 20_000;

// 1つの記載 → 要件の配列（必須・尚可スキル用。選択肢・括弧の補足は1要件にまとめる）
export function parseRequirements(raw: string): SkillRequirement[] {
  let cached = reqCache.get(raw);
  if (!cached) {
    cached = parseUncached(raw);
    if (reqCache.size >= TOKEN_CACHE_MAX) reqCache.clear();
    reqCache.set(raw, cached);
  }
  return cached.map((r) => ({ ...r, members: [...r.members], qualifiers: [...r.qualifiers], ...(r.span ? { span: [...r.span] } : {}) }));
}

// 1つの記載 → 正規化したスキル名の配列（辞書にあれば正規形、無ければ正規化した表記）。
// 要員のスキル・同義辞書・集計用で、選択肢や括弧の補足も1語ずつに分ける
// 文の中に現れる辞書の技術名（正規形）。案件名の中心の技術を知るのに使う（「某企業のPowerBI研修」→ Power BI）
export function techNamesIn(text: string): string[] {
  // 「Java5年以上」は空白を消すと技術名の後ろに数字が続くため、後ろが年・月の数字なら区切りを入れる（java8・es2015 などの版番号は対象外）
  const source = text.normalize('NFKC').toLowerCase();
  const compactText = source.replace(/\s+/g, '').replace(/([a-z#+])(?=\d+(?:\.\d+)?(?:年|ヶ月|か月|ヵ月|カ月))/g, '$1 ');
  const out: string[] = [];
  const missed: Array<{ alias: string; name: string }> = [];
  for (const [alias, name] of ALIAS) {
    if (CANONICAL.get(name.toLowerCase())?.category !== 'skill') continue;
    const a = alias.replace(/\s+/g, '');
    if (a.length < 2) continue;
    const re = /^[a-z0-9]/.test(a) ? new RegExp(`(?<![a-z0-9#+.&])${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9#+&])`) : null;
    if (re ? re.test(compactText) : compactText.includes(a)) out.push(name);
    else if (re && a.length >= 3 && compactText.includes(a)) missed.push({ alias: a, name });
  }
  return uniqueCi(missed.length > 0 ? [...out, ...spacedTechNames(source, missed)] : out);
}

// 空白だけで区切った技術名（「SAP ABAP」「Oracle Java」）は、空白を消した照合では前後の語とつながって読めない。
// 元の空白の位置を語の区切りとして探し直す。長い名前の一部（React Native の React、Java Script の Java）は採らない。
// 後ろが空白と数字の「Java 8」は、版番号の「Java8」と同じ扱いのままにする
function spacedTechNames(source: string, missed: Array<{ alias: string; name: string }>): string[] {
  const breaks = new Set<number>();
  let compact = '';
  for (const part of source.split(/\s+/)) {
    if (compact && part) breaks.add(compact.length);
    compact += part;
  }
  const spansOf = (a: string): Array<[number, number]> => {
    const spans: Array<[number, number]> = [];
    for (let i = compact.indexOf(a); i >= 0; i = compact.indexOf(a, i + 1)) {
      const end = i + a.length;
      const startOk = i === 0 || breaks.has(i) || !/[a-z0-9#+.&]/.test(compact[i - 1]);
      const endOk = end === compact.length || !/[a-z0-9#+&]/.test(compact[end]) || (breaks.has(end) && !/\d/.test(compact[end]));
      if (startOk && endOk) spans.push([i, end]);
    }
    return spans;
  };
  const hits = missed.map((m) => ({ ...m, spans: spansOf(m.alias) })).filter((m) => m.spans.length > 0);
  if (hits.length === 0) return [];
  const longer = [...ALIAS.keys()].map((k) => k.replace(/\s+/g, '')).filter((k) => hits.some((h) => k.length > h.alias.length && k.includes(h.alias))).flatMap(spansOf);
  return hits.filter((h) => h.spans.some(([s, e]) => !longer.some(([ls, le]) => ls <= s && e <= le))).map((h) => h.name);
}

export function tokenizeSkill(raw: string): string[] {
  return uniqueCi(parseRequirements(raw).flatMap((r) => r.span ?? [...r.members, ...r.qualifiers]));
}

// 1つのスキル名として正規化する（同義辞書の照合キー用）。複数の技術に分かれる記載は分けずに
// NFKC・空白の正規化だけをした表記を返す（1語かどうかは tokenizeSkill で確かめる）
export function normalizeSkill(raw: string): string {
  const tokens = tokenizeSkill(raw);
  if (tokens.length === 1) return tokens[0];
  if (tokens.length === 0) return '';
  return raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
}

// スキルの配列を正規化する（各要素を分割・正規化し、大文字小文字を無視して重複を除く。出現順は保つ）。要員のスキル用
// 抽出は括弧の中を別の要素に分けるため（'Java8(Stream/Lambda)' → 'Java', 'Stream', 'Lambda'）、ラムダ式かどうかは配列全体で決める
export function normalizeSkills(raw: string[]): string[] {
  const tokens = uniqueCi(raw.flatMap((item) => tokenizeSkill(item)));
  const lambdaRaw = raw.filter((item) => tokenizeSkill(item).some((t) => t.toLowerCase() === 'lambda'));
  if (lambdaRaw.length === 0 || !lambdaIsExpression(tokens, lambdaRaw.join(' '))) return tokens;
  return uniqueCi(tokens.map((t) => (t.toLowerCase() === 'lambda' ? LAMBDA_EXPRESSION : t)));
}

// 案件の必須・尚可スキルを要件の表記の配列にする。必須の欄に「尚可」「歓迎」の印がある要件は尚可へ移す
// （抽出・DB読出の両方で使う。既存の行も読出時に救済される）
export function normalizeRequirementLists(requiredRaw: string[], preferredRaw: string[]): { required: string[]; preferred: string[] } {
  const seen = new Set<string>();
  const required: string[] = [];
  const preferred: string[] = [];
  const add = (list: string[], label: string) => {
    const k = label.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    list.push(label);
  };
  const moved: string[] = [];
  for (const item of requiredRaw) {
    for (const r of parseRequirements(item)) {
      if (r.preferred) moved.push(r.label);
      else add(required, r.label);
    }
  }
  for (const label of moved) add(preferred, label);
  for (const item of preferredRaw) for (const r of parseRequirements(item)) add(preferred, r.label);
  return { required, preferred };
}

// 要件の表記の配列 → 含まれる技術名（集計・表示用に1語ずつ）
export function requirementMembers(labels: string[]): string[] {
  return uniqueCi(labels.flatMap((l) => parseRequirements(l).flatMap((r) => r.span ?? [...r.members, ...r.qualifiers])));
}

// 辞書にある正規形か（tokenizeSkill の出力に対して使う）
export function isKnownSkill(token: string): boolean {
  return CANONICAL.has(token.toLowerCase());
}

// 辞書は読み込み時に固まるため、控えは捨てなくてよい
const categoryCache = new Map<string, SkillCategory | null>();
const CATEGORY_CACHE_MAX = 50_000;

export function skillCategory(token: string): SkillCategory | null {
  let category = categoryCache.get(token);
  if (category === undefined) {
    category = CANONICAL.get(token.toLowerCase())?.category ?? (phaseRangeOf(token) ? 'phase' : null);
    if (categoryCache.size >= CATEGORY_CACHE_MAX) categoryCache.clear();
    categoryCache.set(token, category);
  }
  return category;
}

export function canonicalSkillNames(): string[] {
  return [...CANONICAL.values()].map((v) => v.name);
}

export function skillDictionaryIssues(): string[] {
  return [...DICTIONARY_ISSUES];
}

const HONORIFIC = /(様|さん|氏|殿|御中|君)$/;
const PERSON_NAME_LIKE = /^(?:[\u4E00-\u9FFF\u3005]{2,6}|[ァ-ヺー]{2,6}|[ぁ-ゖー]{2,8})$/;
// ローマ字の氏名らしい語（'Yamada' 'Taro Yamada' 'yamada taro'）。数字・記号を含まない1〜3語の英字で、どの語も辞書に無いもの
const ROMAJI_NAME_LIKE = /^[A-Za-z][a-z]+(?: [A-Za-z][a-z]+){0,2}$/;

// 1語の英字の未知語は、日本語の音節（ヘボン式のかな）だけでできているときだけ氏名とみなす（'Yamada' 'Suzuki' は数えず、
// 'Redux' 'Recoil' は数える）
const ROMAJI_SYLLABLES = /^(?:(?:[kstpgc](?=[kstpgc]))?(?:ky|gy|sh|ch|ts|ny|hy|my|ry|by|py|j|[kgsztdnhbpmyrwf])?[aiueo]|n)+$/i;

function nameKey(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/[\s.・]/g, '');
}

// 未知語の集計から外す語か（表示名・営業元の会社名や担当者名と同じ語、敬称付きの語。人名・社名の混入を数えない）。
// 辞書にある語は人名・社名とみなさない（社名に「インフラ」が含まれても、技術・役割として数える）
export function isNameLikeToken(token: string, names: string[]): boolean {
  if (isKnownSkill(token)) return false;
  if (HONORIFIC.test(token)) return true;
  // 表示名はイニシャルだけのため、氏名そのものとは照合できない。辞書に無い漢字2〜4文字・カタカナ3文字以下の語は
  // 氏名の混入の恐れがあるため数えない（「山田」「佐々木」「ヤマダ」。技術名の未知語はほぼ英字か長いカタカナ）
  if (PERSON_NAME_LIKE.test(token.normalize('NFKC').replace(/\s+/g, ''))) return true;
  // 英字の未知語のうち、先頭だけ大文字（または全部小文字）で語がすべて辞書に無いものも氏名の恐れがあるため数えない
  // （技術名の未知語は 'Redux' 'Recoil' のような1語が多く件数には影響するが、公開の辞書へ氏名を載せる事故を防ぐ方を採る）
  const t = token.normalize('NFKC').trim();
  if (ROMAJI_NAME_LIKE.test(t) && (t.includes(' ') || ROMAJI_SYLLABLES.test(t)) && t.split(' ').every((w) => !isKnownSkill(w))) return true;
  const key = nameKey(token);
  if (!key) return true;
  return names.some((n) => {
    const nk = nameKey(n);
    return nk.length > 0 && (nk === key || (key.length >= 2 && nk.includes(key)));
  });
}

// 1件分のスキル語の分類（集計用）。counted=数える語、unknown=そのうち辞書に無い語
export function classifySkillTokens(tokens: string[], names: string[]): { counted: string[]; unknown: string[] } {
  const counted = tokens.filter((t) => !isNameLikeToken(t, names));
  return { counted, unknown: counted.filter((t) => !isKnownSkill(t)) };
}

// DB読出用: 案件の必須・尚可スキルのセル（またはマルチセレクト）を要件の表記に（Project のフィールド名で返す）
export function requirementsOf(requiredRaw: string[], preferredRaw: string[]): { requiredSkills: string[]; preferredSkills: string[] } {
  const r = normalizeRequirementLists(requiredRaw, preferredRaw);
  return { requiredSkills: r.required, preferredSkills: r.preferred };
}
