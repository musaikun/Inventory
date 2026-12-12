// 品質の測定: MUST の決まりのうち機械で強制している割合（HARN-02）。一覧は quality/must-rules.json。
// 書いた検査が実在し、関門で走るかを確かめる: script = ci.yml か develop-preview.yml が `node <ref>` で回す、
// lint = 規則が設定にあり、その package の関門の script（app の test:gate・worker の test）が eslint を回す、
// test = 関門で走るテスト（worker の全テスト・e2e/tests/core・smoke）のファイルがある
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const MUST_RULES = 'quality/must-rules.json'
const GATES = ['.github/workflows/ci.yml', '.github/workflows/develop-preview.yml']
const GATE_SCRIPT = { app: 'test:gate', worker: 'test' }

export function checkValid(root, check) {
  const read = (p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : null)
  if (!check || !read(check.ref)) return false
  if (check.kind === 'script') return GATES.some((w) => (read(w) ?? '').includes(`node ${check.ref}`))
  if (check.kind === 'lint') {
    const pkg = JSON.parse(read(`${check.pkg}/package.json`) ?? '{}')
    const script = pkg.scripts?.[GATE_SCRIPT[check.pkg]] ?? ''
    const runsLint = script.includes('eslint') || (script.includes('npm run lint') && (pkg.scripts?.lint ?? '').includes('eslint'))
    return read(check.ref).includes(check.contains) && runsLint
  }
  if (check.kind === 'test') return /^(worker\/(test|src)\/|e2e\/tests\/core\/|e2e\/tests\/smoke\.spec\.js$)/.test(check.ref)
  return false
}

/** HARN-02.monthly: { num: 検査が関門で走る機械の決まり, den: 機械の決まり, broken: 検査を書いたが走っていない, unchecked } */
export function mustRules(root) {
  const { rules } = JSON.parse(readFileSync(join(root, MUST_RULES), 'utf8'))
  const machine = rules.filter((r) => r.machine)
  const ok = machine.filter((r) => checkValid(root, r.check))
  return {
    num: ok.length, den: machine.length,
    broken: machine.filter((r) => r.check && !checkValid(root, r.check)).map((r) => r.id),
    unchecked: machine.filter((r) => !r.check).map((r) => r.id),
  }
}
