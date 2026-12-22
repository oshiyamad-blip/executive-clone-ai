export const meta = { name: 'ses-find-judge', description: '「人を探す」の候補をAIが読んでおすすめ度を付ける（RUN_DIR は引数）', phases: [{ title: 'Judge' }] }
const R = args.runDir
return await parallel(args.nos.map((no) => () => agent(
  `RUN_DIR=${R}。${R}/find_judge_instructions.md を Read で読み、その手順に従う。受付No: ${no}。`,
  { label: `find:${no}`, phase: 'Judge', model: 'sonnet' })))
