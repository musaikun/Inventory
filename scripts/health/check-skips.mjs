// 関門で走るテストを黙って止めていないか（QA-09）。関門（develop-preview・ci）で数秒で回す（HEALTH-001）。
//   node scripts/health/check-skips.mjs … 許可の一覧（quality/test-skips.json）の外の .skip・.only・fixme・test.fail・xit があれば終了コード 1
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { collectRepo } from './collect-repo.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const [e] = collectRepo({ root, sha: 'local', now: new Date().toISOString(), only: ['QA-09.push'] }).evidence
if (e.status !== 'ok') { console.error(`テストの skip の検査が動かない: ${e.value.why ?? ''}`); process.exit(1) }
if (!e.value.pass) {
  console.error('関門のテストを止めている（quality/test-skips.json に理由と期限が無い）:\n' + e.value.outside.map((x) => `  - ${x.file}:${x.line} ${x.what}`).join('\n'))
  process.exit(1)
}
console.log(`テストの skip OK（${e.value.files} files・見つけたもの ${e.value.found}件はすべて許可つき）`)
