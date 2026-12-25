// 1通に複数の要員が載ったメールから、その要員の部分だけを切り出す（純関数）。
// 先頭から決まった文字数を抜粋すると、いつも1人目の経歴になり、別の人の経歴で判定してしまうため
export interface SectionPerson {
  displayName: string;
  station: string;
  age: number | null;
}

const WINDOW = 7; // 名前の行から年齢・最寄駅が出てくるまでの行数
const SEPARATOR = /^\s*[-=＝─━_*＊~〜※]{6,}\s*$/;

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function nameRe(displayName: string): RegExp | null {
  const name = displayName.normalize('NFKC').trim();
  if (!name) return null;
  const letters = /^([A-Za-z])[.・･\s]*([A-Za-z])?[.・･\s]*$/.exec(name);
  const body = letters ? [letters[1], letters[2]].filter(Boolean).join('[.・･\\s]*') : escapeRe(name);
  return new RegExp(`(?<![A-Za-z])${body}(?![A-Za-z])`, 'i');
}

const stationCore = (station: string): string =>
  (station.normalize('NFKC').replace(/[（(].*$/, '').trim().split(/\s+/).pop() ?? '').replace(/駅$/, '');

// 要員ごとの本文。見つからない・ほかの人と区別できないときは空文字（抜粋なしで判定する）
export function engineerSections(body: string, people: SectionPerson[]): string[] {
  if (people.length <= 1) return people.map(() => body);
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  const flat = lines.map((l) => l.normalize('NFKC'));
  const starts = people.map((p) => {
    const re = nameRe(p.displayName);
    const st = stationCore(p.station);
    const age = p.age === null ? null : new RegExp(`(?<!\\d)${p.age}(?=\\s*[歳才)])`);
    const known = (from: number, to: number): number => {
      const t = flat.slice(Math.max(0, from), to).join('\n');
      return (st.length >= 2 && t.includes(st) ? 1 : 0) + (age?.test(t) ? 1 : 0);
    };
    if (re === null) return flat.flatMap((l, i) => (st.length >= 2 && l.includes(st) && known(i - WINDOW, i + WINDOW) === (age ? 2 : 1) ? [i] : []));
    // 「※K.Rと体制必須」のように、ほかの人の欄で触れているだけの行は使わない
    const mentioned = (l: string): boolean => /※/.test(l.slice(0, l.search(re)));
    const hits = flat.flatMap((l, i) => (re.test(l) && !mentioned(l) && known(i, i + WINDOW) > 0 ? [i] : []));
    // 名前の欄が無く駅だけのメール（イニシャルが見つからない）は、年齢と駅の両方がそろう行を使う
    if (hits.length === 0 && age) return flat.flatMap((l, i) => (st.length >= 2 && l.includes(st) && known(i - WINDOW, i + WINDOW) === 2 ? [i] : []));
    return hits;
  });
  // 見出しの上の行（「■要員1」など）から含める
  const top = (i: number): number => {
    let s = i;
    while (s > 0 && i - s < 3 && flat[s - 1].trim() !== '' && !SEPARATOR.test(flat[s - 1])) s -= 1;
    return s;
  };
  const owners = new Map<number, Set<number>>();
  starts.forEach((list, p) => list.forEach((i) => owners.set(i, (owners.get(i) ?? new Set()).add(p))));
  const marks = [...owners.keys()].sort((a, b) => a - b);
  return people.map((_, p) => {
    let best = '';
    for (const i of starts[p]) {
      if ((owners.get(i)?.size ?? 0) > 1) continue;
      const next = marks.find((m) => m > i && !(owners.get(m)?.has(p) ?? false));
      const prev = marks.filter((m) => m < i).pop() ?? -1;
      const text = lines.slice(Math.max(top(i), prev + 1), next === undefined ? lines.length : Math.max(i + 1, top(next))).join('\n').trim();
      // 冒頭の一覧の行（1人1行）より、詳しく書かれた部分を使う
      if (text.length > best.length) best = text;
    }
    return best;
  });
}
