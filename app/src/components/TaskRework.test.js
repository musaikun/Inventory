import { it, expect, vi } from 'vitest'
import { createApp, reactive, nextTick } from 'vue'
import { askText } from '../composables/askConfirm.js'
import { apiFetch } from '../utils/api.js'
import { pullTasks } from '../composables/useTasks.js'
import TaskRework from './TaskRework.vue'

vi.mock('../composables/askConfirm.js',()=>({askText:vi.fn()}))
vi.mock('../utils/api.js',()=>({apiFetch:vi.fn(async()=>({ok:true})),ApiError:Error}))
vi.mock('../composables/storeShopCode.js',()=>({shopCode:{value:'SHOPAA'}}))
vi.mock('../composables/useAuth.js',()=>({isAdmin:{value:false},isAuthenticated:{value:true},currentStaff:{value:null}}))
vi.mock('../composables/useTasks.js',()=>({isTaskSyncing:()=>false,pullTasks:vi.fn(async()=>true)}))
it('本人だけが戻せる。依頼者は理由付きで依頼・撤回、第三者は状態のみ',async()=>{
  const task=reactive({id:'t',text:'検品',updatedAt:'v1',doneAt:'d',rework:'other'})
  const root=document.createElement('div')
  const app=createApp(TaskRework,{task})
  app.mount(root)
  const click=()=>root.querySelector('button').click()
  const body=i=>JSON.parse(apiFetch.mock.calls[i][1].body)
  try {
    expect(root.textContent).toContain('再対応を依頼')
    click()
    await nextTick()
    const form=()=>root.querySelector('form').dispatchEvent(new Event('submit',{cancelable:true}))
    expect(root.querySelector('input')).toBeNull()   // 古い Worker では期限を出さない
    form()
    await nextTick()
    expect(root.textContent).toContain('理由を入力してください')
    expect(apiFetch).not.toHaveBeenCalled()
    const area=root.querySelector('textarea')
    area.value='数を確認'
    area.dispatchEvent(new Event('input'))
    form()
    form()
    await vi.waitFor(()=>expect(pullTasks).toHaveBeenCalledOnce())
    expect(body(0)).toMatchObject({assignmentAction:'requestRework',reason:'数を確認',expectedAt:'v1'})
    task.rework='pending'
    await nextTick()
    expect(root.querySelector('button')).toBeNull()
    task.rework='sent'
    await nextTick()
    click()
    await vi.waitFor(()=>expect(pullTasks).toHaveBeenCalledTimes(2))
    expect(body(1).assignmentAction).toBe('withdrawRework')
    Object.assign(task,{rework:'received',reworkReason:'数を確認',updatedAt:'v2'})
    await nextTick()
    expect(root.textContent).toContain('数を確認')
    expect(root.textContent).toContain('未完了に戻す')
    click()
    await vi.waitFor(()=>expect(pullTasks).toHaveBeenCalledTimes(3))
    expect(body(2)).toMatchObject({assignmentAction:'reopen',expectedAt:'v2'})
    // 新しい Worker: 対応不要は理由つき。答えのあと、依頼した人は管理者へ回せる
    Object.assign(task,{startedAt:null})
    await nextTick()
    const press=t=>[...root.querySelectorAll('button')].find(b=>b.textContent===t).click()
    askText.mockResolvedValueOnce(null)
    press('対応不要')
    await new Promise(r=>setTimeout(r))
    expect(apiFetch).toHaveBeenCalledTimes(3)
    askText.mockResolvedValueOnce('確認済み')
    press('対応不要')
    await vi.waitFor(()=>expect(pullTasks).toHaveBeenCalledTimes(4))
    expect(body(3)).toMatchObject({assignmentAction:'declineRework',reason:'確認済み'})
    Object.assign(task,{rework:'sent',reworkAnswer:'確認済み'})
    await nextTick()
    press('管理者に確認を依頼')
    await vi.waitFor(()=>expect(pullTasks).toHaveBeenCalledTimes(5))
    expect(body(4).assignmentAction).toBe('escalateRework')
  } finally { app.unmount() }
})
