// 招待の QR コード: 作る・出す／閉じる。一度作った絵は使い回す。
import { ref } from 'vue'
import QRCode from 'qrcode'

export function useInviteQr(shareUrl: () => string) {
  const qrDataUrl = ref('')
  const showQR    = ref(false)

  async function generateQR(): Promise<void> {
    const url = shareUrl()
    if (!url) return
    try {
      qrDataUrl.value = await QRCode.toDataURL(url, {
        width: 200,
        margin: 1,
        color: { dark: '#12303a', light: '#ffffff' },
      })
    } catch { /* QR を作れなければ URL だけを出す */ }
  }

  async function toggleQR(): Promise<void> {
    showQR.value = !showQR.value
    if (showQR.value && !qrDataUrl.value) {
      await generateQR()
    }
  }

  return { qrDataUrl, showQR, generateQR, toggleQR }
}
