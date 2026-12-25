# 添付の写真から位置情報を除き、消した業務の添付を片付ける

- version: 0.307.0
- task: UX-001

User の依頼（2点）。

- 写真（JPEG・PNG・WebP・HEIC）の付加情報を、端末で送る前と Worker で保存する前に取り除く（`shared/photoMeta.ts`）。画素はそのまま、JPEG・HEIC の向きは残す。
  写真として読めないもの・動画つきの HEIC は断る。Pillow・pillow-heif で作った実ファイルで、画素が同じことと付加情報が無いことを確かめた
- 共有の業務・定期・全員完了を消すと、元に戻せる30日の後に添付も消す（`worker/src/taskFileCleanup.ts`・毎時の定期処理で店を24に分けて1日1回）
- プライバシーポリシーの2か所を今の動きに合わせた。migration は無い

残件: Worker の本番 apply（User）。それより前に添付した写真の付加情報は残っている。PDF・文書の中の写真は対象外。iPhone の実機の HEIC は未確認。
