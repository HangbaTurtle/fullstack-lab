import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,newSection,newItem} from '../public/model.js';
import {paginate} from '../public/paper.js';

// A deterministic geometry adapter for the pagination decisions.
// It gives a detail 10 code points per 10px line and 100px per sheet.
// Real typography still needs a browser test. No font or browser is emulated here.
class Box {
  constructor(){
    this.className='';this.children=[];this.textContent='';
    this.style={setProperty(){}};
    this.dataset={};
    this.classList={add:name=>this.className+=' '+name};
  }
  get firstElementChild(){return this.children[0];}
  get lastElementChild(){return this.children.at(-1);}
  get childElementCount(){return this.children.length;}
  get clientHeight(){return 100;}
  append(...nodes){
    for(const node of nodes) {node.remove(); node.parent=this;this.children.push(node);}
  }
  remove(){
    if(this.parent) this.parent.children.splice(this.parent.children.indexOf(this),1);
    this.parent=null;
  }
  replaceChildren(){this.children=[];}
  get size(){
    if(this.className==='paper-detail') return Math.ceil(Array.from(this.textContent).length/10)*10;
    if(this.className==='paper-heading' || this.className==='paper-row') return 10;
    if(this.className==='paper-head') return 30;
    if(this.className==='print-area') return this.clientHeight;
    return this.children.reduce((sum,node)=>sum+node.size,0);
  }
  getBoundingClientRect() {
    const index=this.parent?.children.indexOf(this);
    const start=this.parent?.className==='print-area'
      ? this.parent.children.slice(0,index).reduce((total,node)=>total+node.size,0):0;
    return {height:this.size,bottom:start+this.size};
  }
  collect(name) {
    if(this.className===name) return [this.textContent];
    return this.children.flatMap(c=>c.collect(name));
  }
}

function layout(doc) {
  const previous=globalThis.document;
  globalThis.document={createElement:()=>new Box()};
  try {
    const pages=paginate(doc,new Box());
    for (const sheet of pages) {
      const area=sheet.firstElementChild;
      assert.ok(area.children.length);
      assert.ok(area.lastElementChild.getBoundingClientRect().bottom<=area.clientHeight);
    }
    return pages;
  } finally {
    if(previous) globalThis.document=previous;
    else delete globalThis.document;
  }
}

test('空文档返回单张占位页；隐藏模块不参与分页',()=>{
  const doc=blank();
  doc.sections=[newSection('project',[newItem('标题','','','x'.repeat(800))])];
  doc.sections[0].hidden=true;
  const pages=layout(doc);
  assert.equal(pages.length,1);
  assert.equal(pages[0].collect('paper-placeholder').length,1);
  assert.deepEqual(pages[0].collect('paper-detail'),[]);
});

test('空间不足时，短条目连同模块标题移到下一页',()=>{
  const doc=blank();
  doc.identity.name='示例';
  doc.sections=[
    newSection('experience',[newItem('标题','','','A'.repeat(30))]),
    newSection('project',[newItem('案例','','','B'.repeat(20))])
  ];
  const pages=layout(doc);
  assert.equal(pages.length,2);
  assert.deepEqual(pages[0].collect('period-name'),['工作经历']);
  assert.deepEqual(pages[1].collect('period-name'),['项目经验']);
  assert.deepEqual(pages[1].collect('paper-detail'),['B'.repeat(20)]);
  assert.equal(pages[1].lastElementChild.textContent,'2 / 2');
});

test('长描述多页续排不丢字、不拆分代理对、不会反复附加模块标题',()=>{
  const doc=blank();
  const long='项目🥑说明\n'.repeat(97)+'END';
  doc.sections=[newSection('custom',[newItem('条目','','',long)])];
  const pages=layout(doc);
  assert.ok(pages.length>3);
  const parts=pages.flatMap(p=>p.collect('paper-detail'));
  assert.equal(parts.join(''),long);
  assert.ok(parts.every(p=>p.isWellFormed()));
  assert.deepEqual(pages.flatMap(p=>p.collect('period-name')),['自定义模块']);
});

test('不同剩余空间与文本长度组合保留顺序并稳定终止',()=>{
  for (const length of [5,10,40,50,61,72,80,81,90,100,101,330,3999]) {
    const doc=blank();
    const texts=['A'.repeat(43),'中'.repeat(length),'B'.repeat(42)];
    doc.sections=[newSection('project',texts.map((text,i)=>newItem(String(i),'','',text)))];
    const pages=layout(doc);
    assert.equal(pages.flatMap(p=>p.collect('paper-detail')).join(''),texts.join(''));
  }
});
