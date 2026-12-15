// shared だけの型の検査（shared/tsconfig.json）で読む、両方の実行環境にある名前の宣言（TS-001 段階1）。
// shared は画面（DOM）と Worker の両方で動くので、どちらの型も入れず、使う名前だけをここで宣言する。
// 実行時に使ってよい名前の一覧は eslint.config.mjs の both（no-undef）。ここに足すのは、その中で使った分の形だけ。
// app・worker の型の検査は自分の実行環境の型（DOM・workers-types）で shared を見るので、このファイルを exclude する（重なると宣言がぶつかる）

declare class TextEncoder {
  encode(input?: string): Uint8Array
}

declare const crypto: {
  readonly subtle: {
    digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer>
  }
}
