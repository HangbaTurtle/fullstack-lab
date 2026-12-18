// Slotly is optional. No URLs, admin tokens or free-text notes come from the browser.
import { ApiError } from './validate.mjs'

const localClock = new Intl.DateTimeFormat('sv-SE', {
  timeZone:'Asia/Shanghai', year:'numeric', month:'2-digit', day:'2-digit',
  hour:'2-digit', minute:'2-digit', hourCycle:'h23'
})

export async function readAppointments(port=4174) {
  try {
    const response=await fetch('http://127.0.0.1:'+port+'/api/admin/bookings',{
      redirect:'error',signal:AbortSignal.timeout(3000)
    })
    if(!response.ok)throw new Error()
    const {bookings,services}=await response.json()
    return bookings.map(({id,service,start,status,version,name,email})=>{
      const title=services.find(s=>s.id===service)?.title
      if(!title || typeof title!=='string'||typeof id!=='string'||!/^[a-f0-9-]{36}$/i.test(id)
        ||!Number.isSafeInteger(start)||!Number.isSafeInteger(version)||version<1
        ||!['confirmed','cancelled'].includes(status)||typeof name!=='string'||typeof email!=='string')throw new Error()
      return {id,title,status,version,name,email,at:localClock.format(new Date(start))}
    })
  } catch {
    throw new ApiError(503,'未能读取预约。请用套件启动器同时运行 Slotly 和 FlowCRM。')
  }
}

export const slotlySchema = `
  CREATE TABLE IF NOT EXISTS slotly_links (
    bookingId TEXT PRIMARY KEY,
    version INTEGER NOT NULL,
    dealId TEXT NOT NULL UNIQUE REFERENCES deals(id) ON DELETE CASCADE,
    taskId TEXT REFERENCES tasks(id) ON DELETE SET NULL,
    lastDate TEXT NOT NULL
  ) STRICT;
  PRAGMA user_version = 2;`

export function appointmentSync({ db, create, change, getRecord, log, snapshot, transaction }) {
  function linkFor(id){
    return db.prepare('SELECT * FROM slotly_links WHERE bookingId = ?').get(id)
  }

  // Slotly owns the schedule. Commercial decisions and user edits belong to the CRM.
  function syncBooking(b) {
    const link = linkFor(b.id)
    if (link && link.version >= b.version) return link.dealId
    const day = b.at.slice(0,10), now = new Date().toISOString()
    const task = {title:'参加' + b.title + ' · ' + b.at.slice(-5) + '（北京时间）', dueDate: day}
    if (!link) {
      if (b.status !== 'confirmed') throw new ApiError(409,'已取消的预约无法创建商机')
      const matches = db.prepare('SELECT id FROM companies WHERE lower(email)=lower(?)').all(b.email)
      if (matches.length>1) throw new ApiError(409,'多个客户使用相同邮箱，请在客户档案中核实后同步')
      let companyId = matches[0]?.id
      if (!companyId) {
        let name=b.name
        if(db.prepare('SELECT id FROM companies WHERE name=?').get(name)) name=name.slice(0,85)+' · '+b.id.slice(0,8)
        companyId = create('companies',{ name,contact:b.name,email:b.email,color:'#be5c33' })
      }
      const dealId = create('deals',{title:b.title+' · '+b.name,companyId,dueDate:day,source:'Slotly 预约'})
      const taskId = create('tasks',{...task,dealId})
      db.prepare('INSERT INTO slotly_links VALUES (?,?,?,?,?)').run(b.id,b.version,dealId,taskId,day)
      log(dealId,'导入预约 · '+b.at+' 北京时间',now)
      return dealId
    }
    const d=getRecord('deals',link.dealId)
    const t=link.taskId && getRecord('tasks',link.taskId)
    const cancel = b.status==='cancelled'
    if(t && !t.done && t.dealId===d.id) {
      if(cancel) change('tasks',t.id,{version:t.version},true)
      else change('tasks', t.id, {...task,version:t.version}, false)
    }
    if(!['won','lost'].includes(d.stage) && d.dueDate===link.lastDate){
      change('deals',d.id,{dueDate:cancel?'':day,version:d.version},false)
    }
    log(d.id,cancel?'预约已取消，商机阶段保持不变':'预约改期至 '+b.at+' 北京时间',now)
    db.prepare('UPDATE slotly_links SET version=?, lastDate=? WHERE bookingId=?').run(b.version,day,b.id)
    return d.id
  }

  return {
    preview: bookings => bookings.map(({id,version,at,title,status,name})=>{
      const link = linkFor(id)
      const state=link ? (version>link.version?'更新':'已同步') : (status==='cancelled'?'已取消':'导入')
      return {id,at,title,status,name,state,dealId:link?.dealId}
    }),
    sync: booking => transaction(()=>({dealId:syncBooking(booking),state:snapshot()}))
  }
}
