/**
 * PDF を開くときの pdfjs の設定（取込・元の紙の表示で共通）。
 *
 * PDF は取引先から届く外部のファイルなので、中身に仕込まれたものを動かさない設定を明示する。
 * - enableXfa: false … XFA フォームを組み立てない（既定も false。版が変わっても固定する）
 * フォントの描画で文字列からコードを作る道（isEvalSupported）は pdfjs-dist 6 で無くなった（CSP でも止めている）。
 * 注釈レイヤー（AnnotationLayer）と PDF 内のスクリプト（enableScripting）は使わない。
 * 5.6.83〜6.2.107 の既知の脆弱性（GHSA-hq66-cqwq-w95j）は 6 で直った。前提（スクリプトを有効にした使い方と、
 * スクリプトを許す CSP）にも、この App は当たらない（テストで固定している）。
 */
export interface PdfDocumentOptions {
  data: Uint8Array
  cMapUrl: string | undefined
  cMapPacked: true
  enableXfa: false
}

export function pdfDocumentOptions(data: Uint8Array, cMapUrl: string | undefined): PdfDocumentOptions {
  return {
    data,
    cMapUrl,
    cMapPacked: true,
    enableXfa: false,
  }
}
