// 案件の必須に性別の指定（「女性のみ」「26〜35歳までの女性」等）があるとき、合わない性別の自社社員を組まないための読み取り。
// 性別はAI判定には渡さない。判定の前の機械の足切りだけに使う
import type { Project } from '../types/index.js';

export type Gender = '男性' | '女性';

const NO_PREFERENCE = /男女(?:問わず|不問)|性別(?:問わず|不問)/;

// 「女性活躍」「女性も歓迎」「女性エンジニア在籍」には一致しない
function onlyPattern(word: Gender): RegExp {
  return new RegExp(`${word}(?:の方)?(?:のみ|限定|希望|必須)|(?:歳|才)(?:まで|以下|位まで)?の${word}|(?:経験|スキル)(?:が|の)?(?:\\d+年(?:以上)?)?ある${word}|必須\\s*:\\s*${word}の方(?![もがと])|${word}(?:の方)?\\s*\\(性別指定\\)|${word}指定(?!なし|無し|不要)`);
}

const FEMALE_ONLY = onlyPattern('女性');
const MALE_ONLY = onlyPattern('男性');

export function requiredGenderOf(text: string): Gender | null {
  const t = text.normalize('NFKC');
  if (NO_PREFERENCE.test(t)) return null;
  const female = FEMALE_ONLY.test(t);
  const male = MALE_ONLY.test(t);
  if (female === male) return null;
  return female ? '女性' : '男性';
}

type GenderProject = Pick<Project, 'title' | 'businessFlow' | 'requiredSkills'> & Partial<Pick<Project, 'detail'>>;

export function projectRequiredGender(p: GenderProject): Gender | null {
  return requiredGenderOf([p.title, p.detail ?? '', p.businessFlow, p.requiredSkills.join('\n')].join('\n'));
}

// 社員の性別が分からないときは通す（営業リストで人が見る）
export function excludedByGender(gender: Gender | undefined, p: GenderProject): boolean {
  if (!gender) return false;
  const required = projectRequiredGender(p);
  return required !== null && required !== gender;
}
