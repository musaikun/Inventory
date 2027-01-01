// MCP の業務の道具の入力の形（JSON Schema）。中身の確かめは mcpTaskPlan.ts・mcpTaskEdit.ts（ここは AI への案内）。
// 画面の項目との対応は docs/task-mcp-map.md。数は taskStore.ts・checklistHandler.ts・templateHandler.ts の上限と同じ
type Schema = Record<string, unknown>

const S = (description: string, extra: Schema = {}): Schema => ({ type: 'string', description, ...extra })
const STRS = (description: string, maxItems: number): Schema => ({ type: 'array', items: { type: 'string', minLength: 1, maxLength: 100 }, maxItems, description })
const NULLABLE_S = (description: string, extra: Schema = {}): Schema => ({ type: ['string', 'null'], description, ...extra })
const RENAME = (description: string): Schema => ({
  type: 'array', description,
  items: { type: 'object', properties: { id: { type: 'string' }, text: { type: 'string', minLength: 1, maxLength: 100 } }, required: ['id', 'text'], additionalProperties: false },
})

const ASSIGNEE = S('担当の人の名前（任意）。店のオーナーかスタッフだけ（list_staff で確かめる）。入れると assign は person になる', { maxLength: 40 })
const NOTE = NULLABLE_S('メモ（500字まで・改行可）。直すとき null で外す', { maxLength: 500 })
const TIME = (d: string): Schema => NULLABLE_S(`${d} HH:MM（24時間）。直すとき null で外す`)
const TIME_MODE = NULLABLE_S('時刻の意味: by＝その時刻までに・from＝その時刻から（endTime があるときは from）', { enum: ['by', 'from', null] })
const WEEKDAYS: Schema = { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 }, description: 'repeat が weekly のとき: 曜日の番号（0=日・1=月…6=土）' }
const MONTHDAYS: Schema = { type: 'array', items: { type: ['integer', 'string'] }, description: 'repeat が monthly のとき: 日（1〜31）と月末の "L"。単独で W[1〜5またはL][曜日0〜6]、E1〜27（月末の何日前）、B0〜15（最終営業日の何営業日前）も可' }
const TIMES: Schema = { type: 'array', items: { type: 'string' }, maxItems: 8, description: '1日の時刻 HH:MM の並び（8つまで・朝と夜など）。時刻なしなら空' }

export const TASK_SCHEMA: Schema = {
  type: 'object',
  properties: {
    text: S('やることの中身（200字まで・チェック項目付きの本日・予定は60字まで）', { minLength: 1, maxLength: 200 }),
    date: S('する日 YYYY-MM-DD（既定は今日。日付を決めないなら空文字）。deadline と一緒なら始める日'),
    deadline: S('締め切り YYYY-MM-DD か "undecided"（いつ終わるか分からない）。入れると締め切りまで毎日出る進行中になる（時刻は付けられない）'),
    dueTime: TIME('時刻'),
    endTime: TIME('終わりの時刻（dueTime より後）'),
    timeMode: TIME_MODE,
    note: NOTE,
    checklist: STRS('チェック項目の並び。本日・予定ならその日1回のチェック表（50まで）、日付なし・進行中なら子タスク（20まで）', 50),
    adminsOnly: { type: 'boolean', description: '管理者だけに見せる（既定 false）' },
    assignee: ASSIGNEE,
    assign: { type: 'string', enum: ['anyone', 'all', 'none'], description: '担当の決め方（assignee が無いとき）: anyone=誰でも（既定）/ all=全員がそれぞれ / none=未定' },
  },
  required: ['text'],
  additionalProperties: false,
}

export const EVENT_SCHEMA: Schema = {
  type: 'object',
  properties: {
    text: S('イベントの名前（200字まで）', { minLength: 1, maxLength: 200 }),
    date: S('日 YYYY-MM-DD（既定は今日。過ぎた日も可）'),
    endDate: S('何日か続くときの終わりの日 YYYY-MM-DD（date より後）'),
    startTime: TIME('始まりの時刻'),
    endTime: TIME('終わりの時刻（startTime より後）'),
    note: NOTE,
  },
  required: ['text'],
  additionalProperties: false,
}

export const UPDATE_SCHEMA: Schema = {
  type: 'object',
  properties: {
    id: S('直すやること・イベントの id（list_tasks）'),
    text: S('中身（200字まで）', { minLength: 1, maxLength: 200 }),
    date: S('日 YYYY-MM-DD（やることを日付なしにするなら空文字・過ぎた日へは移せない。イベントは過ぎた日も可）'),
    dueTime: TIME('時刻（イベントは始まり）'),
    startTime: TIME('イベントの始まりの時刻（dueTime と同じ）'),
    endTime: TIME('終わりの時刻'),
    timeMode: TIME_MODE,
    endDate: NULLABLE_S('イベントの終わりの日 YYYY-MM-DD（null で1日だけに）'),
    note: NOTE,
    adminsOnly: { type: 'boolean', description: '管理者だけに見せる' },
    category: NULLABLE_S('予定ボードの色: prep（仕込み）・clean（掃除）・order（発注）・null', { enum: ['prep', 'clean', 'order', null] }),
    progress: S('doing＝進行中（進行中でないものは今日から始める）・waiting＝待ち', { enum: ['doing', 'waiting'] }),
    waitNote: NULLABLE_S('待っているもの（60字まで・進行中だけ）', { maxLength: 60 }),
    deadline: NULLABLE_S('締め切り YYYY-MM-DD（進行中だけ。null か "undecided" で未定）'),
    addSteps: STRS('足す子タスクの並び（合わせて20まで）', 20),
    renameSteps: RENAME('子タスクの名前を直す [{ id, text }]（id は list_tasks の steps）'),
    assignee: ASSIGNEE,
    assign: { type: 'string', enum: ['anyone', 'all', 'none'], description: '担当の決め方（人を外すときも）' },
  },
  required: ['id'],
  additionalProperties: false,
}

export const LOG_SCHEMA: Schema = {
  type: 'object',
  properties: {
    id: S('やることの id（list_tasks）'),
    body: S('経過（300字まで）', { minLength: 1, maxLength: 300 }),
  },
  required: ['id', 'body'],
  additionalProperties: false,
}

export const ROUTINE_SCHEMA: Schema = {
  type: 'object',
  properties: {
    name: S('繰り返しの名前（60字まで）', { minLength: 1, maxLength: 60 }),
    repeat: S('daily＝毎日・weekly＝曜日で・monthly＝日で', { enum: ['daily', 'weekly', 'monthly'] }),
    weekdays: WEEKDAYS,
    monthDays: MONTHDAYS,
    times: TIMES,
    items: STRS('チェック項目の並び（50まで・無ければ押せば済む1件）', 50),
    startDate: S('始める日 YYYY-MM-DD（既定は今日・今日以降）'),
    carryOver: { type: 'boolean', description: 'true で、できなかった回を済むまで持ち越す（既定 false＝未実施として残る）' },
    assignee: ASSIGNEE,
    assign: { type: 'string', enum: ['anyone'], description: '担当の決め方（assignee が無いとき）: anyone=誰でも（既定）' },
  },
  required: ['name', 'repeat'],
  additionalProperties: false,
}

export const UPDATE_CHECKLIST_SCHEMA: Schema = {
  type: 'object',
  properties: {
    id: S('直す繰り返し・チェック表の id（list_checklists）'),
    name: S('名前（60字まで）', { minLength: 1, maxLength: 60 }),
    addItems: STRS('足すチェック項目の並び（合わせて50まで）', 50),
    renameItems: RENAME('チェック項目の名前を直す [{ id, text }]（id は list_checklists の items）'),
    repeat: S('繰り返しだけ: daily・weekly・monthly', { enum: ['daily', 'weekly', 'monthly'] }),
    weekdays: WEEKDAYS,
    monthDays: MONTHDAYS,
    times: TIMES,
    startDate: S('始める日（その日1回のチェック表はその日）YYYY-MM-DD・今日以降'),
    paused: { type: 'boolean', description: '繰り返しだけ: true でお休み（予定に出さない）・false で戻す' },
    carryOver: { type: 'boolean', description: '繰り返しだけ: true で、これからの未実施を済むまで持ち越す・false で持ち越さない（未実施として残る）' },
    assignee: ASSIGNEE,
    assign: { type: 'string', enum: ['anyone'], description: '人を外して誰でもにする' },
  },
  required: ['id'],
  additionalProperties: false,
}

export const TEMPLATE_SCHEMA: Schema = {
  type: 'object',
  properties: {
    id: S('直すお気に入りの id（list_templates）。無ければ新しく足す'),
    kind: S('種類: task＝やること・someday＝日付なし・progress＝進行中・checklist＝チェック表の項目のひな形・routine＝繰り返し（新しく足すときは必須）',
      { enum: ['task', 'someday', 'progress', 'checklist', 'routine'] }),
    name: S('名前（60字まで）', { minLength: 1, maxLength: 60 }),
    items: STRS('checklist の項目の並び（新しく足すとき・50まで）', 50),
    addItems: STRS('checklist に足す項目（直すとき）', 50),
    renameItems: RENAME('checklist の項目の名前を直す [{ id, text }]'),
    repeat: S('checklist・routine: none（checklist だけ）・daily・weekly・monthly', { enum: ['none', 'daily', 'weekly', 'monthly'] }),
    weekdays: WEEKDAYS,
    monthDays: MONTHDAYS,
    times: TIMES,
    dueTime: TIME('task の時刻'),
    note: NOTE,
    assignee: ASSIGNEE,
    assign: { type: 'string', enum: ['anyone', 'all'], description: '担当の決め方（assignee が無いとき）' },
  },
  additionalProperties: false,
}
