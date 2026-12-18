import test from 'node:test'
import assert from 'node:assert/strict'
import {asCSV, prioritize, summarize, delta, localDay} from '../public/logic.js'
import {esc,opts} from '../public/view.js'
import {makeSeed} from '../public/seed.js'
const today='2026-12-19'
const d=(id,amount,dueDate,stage='lead')=>({id,stage,amount,dueDate})
test('Follow-up uses earliest unfinished task and excludes closed deals',()=>{
  const deals=[d('i',8,'2026-12-26'), d('j',400,'2026-12-17','won'),d('k',2,'2026-12-18','lost')]
  const tasks=[{done:false,title:'联系',dealId:'i',dueDate:today},{done:true,dealId:'i',dueDate:'2026-12-17'}]
  const queue=prioritize(deals,tasks,today)
  assert.equal(queue.length,1)
  assert.equal(queue[0].day,0)
  assert.equal(queue[0].next,'联系')
})
test('Follow-up orders overdue, today, missing plan and future, resolving ties by amount',()=>{
  const a=[d('a',1,today),d('b',3,today),d('c',4,''),d('d',5,'2026-12-20'),d('e',1,'2026-12-18')]
  assert.deepEqual(prioritize(a,[],today).map(x=>x.deal.id),['e','b','a','c','d'])
})
test('Local dates do not compare UTC timestamps at midnight',()=>{
  assert.equal(localDay(new Date(2026,11,19,0,1)),today)
  assert.equal(delta('2028-03-01','2028-02-28'),2)
  assert.equal(delta('','2028-02-28'),Infinity)
})
test('Amounts use integer cents and win rate only considers closed deals',()=>{
  assert.equal(summarize([]).rate,'—')
  const deals=[d('a',0.1,today),d('b',0.2,today),d('c',50,'','won'),d('d',10,'','lost')]
  assert.deepEqual(summarize(deals),{open:2,amount:.3,wonAmount:50,wins:1,closed:2,rate:'50%'})
})
test('UTF-8 CSV quoting and basic spreadsheet formula protection',()=>{
  assert.equal(asCSV([['a,"x"',' =1+1']]),"\uFEFF\"a,\"\"x\"\"\",\"' =1+1\"")
})
test('Template values are escaped for controls and titles',()=>{
  assert.equal(esc('<b>&'), '&lt;b&gt;&amp;')
  assert.ok(!opts([['x"','<i>']], 'x"').includes('<i>'))
})
test('Every sample action references a known deal and company',()=>{
  const db=makeSeed()
  for(const t of [...db.tasks,...db.notes,...db.events])assert.ok(db.deals.some(x=>x.id===t.dealId))
  for(const deal of db.deals)assert.ok(db.companies.some(x=>x.id===deal.companyId))
})
