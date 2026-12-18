import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,sample,validate,newItem,newSection} from '../public/model.js';
import {content,library,review,styling,timeline} from '../public/view.js';
import {plainResume,scanTerms,compare} from '../public/review.js';
import {SaveQueue} from '../public/sync.js';

test('格式校验拒绝未知字段、恶意样式、错误类型和过长文本',()=>{
  assert.ok(validate(sample())>0);
  assert.ok(validate(blank())>0);
  const edits=[
    d=>d.title='   ',
    d=>d.sections[0].items[0].headline='混入\u0001',
    d=>d.sections[0].items[0].period='X'.repeat(61),
    d=>d.sections[0].hidden='true',
    d=>d.sections[0].kind='constructor',
    d=>d.sections[0].items=Array.from({length:21},()=>newItem()),
    d=>d.sections=Array.from({length:16},()=>newSection()),
    d=>d.sections[0].items=Array.from({length:7},()=>newItem('','','','中'.repeat(4000))),
    d=>d.identity.summary='\ud800',
    d=>d.style.color='red; background:url(x)',
    d=>d.style.theme=['grove'],
    d=>d.style.font='__proto__',
    d=>d.style.line=Infinity,
    d=>d.style.size=999,
    d=>d.extra='未知',
  ];
  for(const edit of edits) {
    const d=blank();edit(d);
    assert.throws(()=>validate(d),TypeError);
  }
});

test('导入恶意文本只能作为纯文本，不注入控件或标签',()=>{
  const payload='</textarea><img src=x onerror="alert(1)">';
  const d=blank(payload);
  d.identity.summary=payload;
  d.identity.email=payload;
  d.sections[0].items[0].detail=payload;
  validate(d);
  const entry={id:'sample',color:'#333333',title:d.title,changed:new Date().toISOString(),version:2};
  const html=[
    content(d,new Set(['identity','0'])),library([entry],'sample'),review(d,payload),
    styling(d),timeline([entry],entry)
  ].join('');
  assert.ok(html.includes('&lt;img'));
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes(payload));
});

test('岗位关键词忽略隐藏模块与重复词，中英文混排不把 JavaScript 当作 Java',()=>{
  const d=blank('标题不能命中');
  d.identity.role='前端 JavaScript 工程师';
  d.sections=[newSection('project',[newItem('项目','','','可视化测试，SQL 服务器、Ｃ＋＋')]),newSection('skills',[newItem('隐藏词')])];
  d.sections[1].hidden=true;
  const result=scanTerms(d,'Java, JavaScript，sql，SQL、C++；可视化\n隐藏词, 标题不能命中');
  assert.deepEqual(result.map(x=>x.matched),[false,true,true,true,true,false,false]);
  assert.doesNotMatch(plainResume(d),/隐藏词/);
});

test('旧稿比较列出具体字段、模块顺序、隐藏状态和条目位置',()=>{
  const d=sample(),next=structuredClone(d);
  assert.deepEqual(compare(d,next),[]);
  next.identity.phone='123';
  next.style.margin+=1;
  next.sections[0].items[1].detail='改动';
  next.sections[0].hidden=true;
  next.sections.reverse();
  const changes=compare(d,next).join('；');
  for(const needle of ['电话','页边距','模块顺序','工作经历 · 已隐藏','第 2 项']) assert.ok(changes.includes(needle));
});

test('岗位证据按可见性排序，隐藏命中可定位但不计分，定位路径确实存在',()=>{
  const d=blank();
  d.identity.summary='专注于工程效率';
  d.sections=[
    newSection('experience',[newItem('旧经历','','','Python, Go')]),
    newSection('project',[newItem('简历工具','Python 服务端')])
  ];
  d.sections[0].hidden=true;
  const [python,go,summary,missing]=scanTerms(d,'Python,Go,工程效率,Rust');
  assert.ok(python.matched && !python.hidden);
  assert.equal(python.field,'sections.1.items.0.side');
  assert.equal(python.key,'1-0');
  assert.ok(!go.matched && go.hidden);
  assert.equal(go.field,'sections.0.items.0.detail');
  assert.equal(summary.field,'identity.summary');
  assert.equal(missing.field,undefined);
  const fields=content(d,new Set(['identity','0','1']));
  for(const result of [python,go,summary]) assert.ok(fields.includes('data-field="'+result.field+'"'));
  const rendered=review(d,'Python,Go,工程效率,Rust');
  assert.ok(rendered.includes('已提及 2 / 4 个词'));
  assert.ok(rendered.includes('仅隐藏稿'));
  assert.ok(rendered.includes('未提及'));
});

test('队列合并输入，飞行中的保存不回写旧内容，下一次使用新版本',async()=>{
  let resolveFirst;
  const first=new Promise(resolve=>{resolveFirst=resolve;});
  const calls=[];
  const queue=new SaveQueue(async(id,version,d)=>{
    calls.push([version,d.title]);
    if(calls.length===1) await first;
    return {id,version:version+1,document:d};
  });
  queue.bind({id:'abc',version:3,document:blank('开始')});
  queue.touch();
  queue.row.document.title='第一批';
  queue.touch();
  const run=queue.flush();
  queue.row.document.title='中间态';queue.touch();
  queue.row.document.title='第二批';queue.touch();
  const second=queue.flush();
  assert.throws(()=>queue.bind({}),/保存还未完成/);
  assert.deepEqual(calls,[[3,'第一批']]);
  resolveFirst();
  await Promise.all([run,second]);
  assert.deepEqual(calls,[[3,'第一批'],[4,'第二批']]);
  assert.equal(queue.row.document.title,'第二批');
  assert.equal(queue.row.version,5);
  assert.equal(queue.dirty,false);
});

test('冲突时保留内存草稿并熔断重试，直到显式切换或保存副本',async()=>{
  let attempts=0;
  const queue=new SaveQueue(async()=>{
    attempts++;
    throw Object.assign(new Error('版本冲突'),{status:409});
  });
  queue.bind({id:'old',version:1,document:blank('本地草稿')});
  queue.touch();
  await assert.rejects(queue.flush(),/冲突/);
  assert.ok(queue.dirty && queue.conflict);
  queue.touch();
  await assert.rejects(queue.flush(),/冲突/);
  assert.equal(attempts,1);
  assert.equal(queue.row.document.title,'本地草稿');
  queue.bind({id:'copy',version:1,document:queue.row.document});
  assert.ok(!queue.conflict && !queue.dirty);
});

test('短时网络失败保留脏标记，主动重试后成功',async()=>{
  let attempt=0;
  const queue=new SaveQueue(async()=>{
    if(!attempt++) throw new Error('network');
    return {version:2};
  });
  queue.bind({id:'draft',version:1,document:blank('本地草稿')});
  queue.touch();
  await assert.rejects(queue.flush(),/network/);
  assert.ok(queue.dirty && !queue.conflict);
  await queue.flush();
  assert.equal(queue.row.version,2);
  assert.ok(!queue.dirty);
});
