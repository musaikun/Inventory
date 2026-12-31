/** このタブ（ページの読み込み1回ごと）の印。同じブラウザの別のタブが localStorage へ書いた物と見分ける */
export const TAB_ID: string = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
