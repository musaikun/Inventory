// Worker の秘密（`wrangler secret put` で入れる値）の型（TS-001 段階2）。
// 秘密は wrangler.toml に書かないので、wrangler types が作る Env（worker-configuration.d.ts）に入らない。ここで Env に足す。
// どれも入れていない環境がある（ローカル・プレビュー）ので任意。無いときの扱いは使う側が決める
interface Env {
  /** GET /ops/errors の鍵（opsErrors） */
  OPS_READ_KEY?: string
  /** Web Push の鍵（pushHandler） */
  VAPID_PUBLIC_KEY?: string
  VAPID_PRIVATE_KEY?: string
  VAPID_SUBJECT?: string
  /** ChatGPT のアプリの一覧に載せるときのドメインの確かめの文字（GET /.well-known/openai-apps-challenge・mcpRoutes）。入れるのは User */
  OPENAI_APPS_CHALLENGE?: string
}
