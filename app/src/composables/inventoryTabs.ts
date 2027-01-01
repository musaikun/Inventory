/**
 * 同じブラウザの別のタブが書いた在庫を、このタブの在庫へ品目ごとに重ねる決まり。
 * タブどうしは同じ localStorage を丸ごと書くので、重ねずに書くと後から書いた方が相手の入力を消す。
 * 品目・備考は新しい方。未入力に戻した時刻より古い品目は落とす（サーバーの mergeInventoryPayload と同じ決まり）。
 */
import { isRecord } from './configShape.js'

type Rec = Record<string, unknown>
type Table = Record<string, Rec>

/** このタブの在庫（中身をその場で書き換える） */
export interface TabInventory {
  data: Table
  recountFlags: Rec
  removedAt: Rec
  notes: Table
  entryLog: string[]
}

const _table = (v: unknown): Rec => (isRecord(v) ? v : {})
const _time = (v: unknown): number => Number(v ?? 0) || 0
const _at = (v: unknown, key: string): number => (isRecord(v) ? _time(v[key]) : 0)

function _takeItems(mine: TabInventory, items: Rec, removed: Rec): void {
  for (const [item, entry] of Object.entries(items)) {
    if (!isRecord(entry)) continue
    const at = _time(entry['updatedAt'])
    if (mine.data[item] && _at(mine.data[item], 'updatedAt') >= at) continue
    if (_time(mine.removedAt[item]) > at) continue
    // localEntry は「このタブで入れた」印（ルームの同時入力の判定に使う）。相手の印は引き継がず、
    // このタブの入力が相手を回って戻っただけ（同じ数・単位）なら、このタブの印を残す
    const { localEntry: _mark, ...rest } = entry
    const cur = mine.data[item]
    const own = cur?.['localEntry'] && cur['qty'] === rest['qty'] && (cur['unit'] ?? '') === (rest['unit'] ?? '')
    mine.data[item] = own ? { ...rest, localEntry: true } : rest
    delete mine.removedAt[item]
    if (!mine.entryLog.includes(item)) mine.entryLog.push(item)
  }
  for (const [item, at] of Object.entries(removed)) {
    if (_time(at) <= _time(mine.removedAt[item])) continue
    if (mine.data[item] && _at(mine.data[item], 'updatedAt') >= _time(at)) continue
    delete mine.data[item]
    mine.removedAt[item] = at
  }
}

/** 印には「外した時刻」が無い。相手が書いた時刻より前からある印が相手に無ければ、相手が外したとみなす */
function _takeFlags(mine: TabInventory, flags: Rec, savedAt: number): void {
  for (const item of Object.keys(mine.recountFlags)) {
    if (!flags[item] && _at(mine.recountFlags[item], 'at') <= savedAt) delete mine.recountFlags[item]
  }
  for (const [item, flag] of Object.entries(flags)) if (!mine.recountFlags[item]) mine.recountFlags[item] = flag
}

function _takeNotes(mine: TabInventory, notes: Rec): void {
  for (const [item, note] of Object.entries(notes)) {
    if (isRecord(note) && (!mine.notes[item] || _at(mine.notes[item], 'at') < _at(note, 'at'))) mine.notes[item] = note
  }
}

/** 相手の書いた物に、このタブの新しい分が入っていないか */
function _hasMore(mine: TabInventory, items: Rec, flags: Rec, notes: Rec): boolean {
  return Object.entries(mine.data).some(([k, v]) => !items[k] || _at(v, 'updatedAt') > _at(items[k], 'updatedAt'))
    || Object.keys(items).some(k => !mine.data[k])
    || Object.keys(mine.recountFlags).some(k => !flags[k])
    || Object.entries(mine.notes).some(([k, v]) => !notes[k] || _at(v, 'at') > _at(notes[k], 'at'))
}

/** 別のタブが書いた在庫（saved）を mine へ重ねる。戻り値 = mine の方に saved に無い分があるか（あれば書き直す） */
export function mergeTabInventory(mine: TabInventory, saved: Rec): boolean {
  const items = _table(saved['data']), flags = _table(saved['recountFlags']), notes = _table(saved['notes'])
  _takeItems(mine, items, _table(saved['removedAt']))
  _takeFlags(mine, flags, _time(saved['savedAt']))
  _takeNotes(mine, notes)
  return _hasMore(mine, items, flags, notes)
}

/** 2つのタブが残した、送れていない在庫を1つにする。同じ棚卸なら品目ごと、違う棚卸なら新しい方 */
export function mergeQueuedInventory(older: unknown, newer: unknown): unknown {
  if (!isRecord(older) || !isRecord(newer)) return newer
  if (!newer['sessionId'] || older['sessionId'] !== newer['sessionId']) return newer
  const copy = (v: unknown): Table => Object.fromEntries(Object.entries(_table(v)).filter((e): e is [string, Rec] => isRecord(e[1])))
  const mine: TabInventory = {
    data: copy(newer['inventory']), recountFlags: { ..._table(newer['recountFlags']) }, removedAt: { ..._table(newer['removedAt']) },
    notes: copy(newer['notes']), entryLog: [],
  }
  _takeItems(mine, _table(older['inventory']), _table(older['removedAt']))
  _takeNotes(mine, _table(older['notes']))
  return { ...newer, inventory: mine.data, removedAt: mine.removedAt, notes: mine.notes }
}
