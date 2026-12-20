// 招待リンクを送る文: LINE・メール・端末の共有で同じ文を使う。

export function inviteText(label: string): string {
  return `${label}への招待です。下記リンクから参加してください。`
}

export function lineShareUrl(label: string, url: string): string {
  const text = `${inviteText(label)}\n${url}`
  return `https://line.me/R/msg/text/?${encodeURIComponent(text)}`
}

export function mailShareHref(label: string, url: string): string {
  const subject = encodeURIComponent(`${label}への招待`)
  const body    = encodeURIComponent(`${inviteText(label)}\n\n${url}`)
  return `mailto:?subject=${subject}&body=${body}`
}
