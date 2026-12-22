// 「スキル見合い（目安60万程度）」のように、単価の欄でなく文の中にだけ書かれた1人あたりの月額（万円）を読む（純関数）。
// 年収・総額・日額など、月額の単価でない金額は読まない
const NOT_MONTHLY = /年収|年俸|年額|総額|グロス|人月|チーム|合計|人分|日額|時給|若手|年契|以上も/;

export interface TextRate {
  rateMin: number | null;
  rateMax: number | null;
}

export function rateFromText(text: string): TextRate | null {
  const s = text.normalize('NFKC');
  for (const m of s.matchAll(/(?:単価|単金|金額|予算)[^\n。;■◆●・【]{0,45}/g)) {
    // 「/ 精算:140~180h / 年収…」のような次の項目は見ない
    const part = m[0].split(/\s\/\s|\s(?=精算|年齢|面談)/)[0];
    if (NOT_MONTHLY.test(part)) continue;
    const range = /(\d{2,3})\s*万?円?\s*[~〜～\-]\s*(\d{2,3})\s*万/.exec(part);
    const one = /([~〜～])?\s*(\d{2,3})\s*万(?:円)?\s*([~〜～]|以上)?/.exec(part);
    const got: TextRate | null = range
      ? { rateMin: Number(range[1]), rateMax: Number(range[2]) }
      : one
        ? { rateMin: one[1] ? null : Number(one[2]), rateMax: one[3] && !one[1] ? null : Number(one[2]) }
        : null;
    if (!got) continue;
    const nums = [got.rateMin, got.rateMax].filter((n): n is number => n !== null);
    if (nums.every((n) => n >= 20 && n <= 200) && (got.rateMin === null || got.rateMax === null || got.rateMin <= got.rateMax)) return got;
  }
  return null;
}
