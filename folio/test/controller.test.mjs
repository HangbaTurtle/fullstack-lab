import assert from 'node:assert/strict';
import test from 'node:test';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {createApp} from '../server.mjs';

// Controller integration only. A small input/output adapter records text and listeners.
// It does not parse HTML, execute a browser, or test CSS and printed layout.
class Surface {
  constructor() {
    this.listeners={};
    this.dataset={};
    this.children=[];
    this.style={setProperty(){}};
    this.classList={toggle(){},add(){}};
    this.textContent='';
    this.innerHTML='';
  }
  addEventListener(name,callback){this.listeners[name]=callback;}
  setAttribute(){}
  scrollTo(){}
  focus(){}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  get firstElementChild(){return this.children[0];}
  get lastElementChild(){return this.children.at(-1);}
  get childElementCount(){return this.children.length;}
  getBoundingClientRect(){return {bottom:this.className==='print-area'?1000:10};}
  querySelectorAll(){return [];}
}
async function until(condition){
  const end=Date.now()+3000;
  while(!condition()){
    if(Date.now()>end) throw new Error('未观察到预期的界面状态变化');
    await sleep(10);
  }
}

test('控制器连接真实 HTTP 服务，载入样例、触发编辑、保存和检查，服务端能读到修改',async t=>{
  const api=createApp({filename:':memory:'});
  api.listen(0,'127.0.0.1');
  await once(api,'listening');
  t.after(()=>new Promise(resolve=>api.close(resolve)));
  const base='http://127.0.0.1:'+api.address().port;
  const fetchOriginal=globalThis.fetch;
  const timeoutOriginal=globalThis.setTimeout;
  const controls=new Map();
  function select(key) {
    if(!controls.has(key)) controls.set(key,new Surface());
    return controls.get(key);
  }
  const page=new Surface();
  page.querySelector=select;
  page.getElementById=key=>select('#'+key);
  page.createElement=()=>new Surface();
  page.body=new Surface();

  // Node runs each test file in its own isolated process. Restore every shim afterwards.
  const replacements={
    document:page,window:new Surface(),matchMedia:()=>new Surface(),
    ResizeObserver:class{observe(){}},
    requestAnimationFrame:cb=>setImmediate(cb),cancelAnimationFrame:id=>clearImmediate(id),
    fetch:(path,options)=>fetchOriginal(base+path,options),
    setTimeout:(fn,delay)=>{const timer=timeoutOriginal(fn,delay);timer.unref();return timer;}
  };
  for(const [k,value] of Object.entries(replacements)){
    const original=globalThis[k];
    globalThis[k]=value;
    t.after(()=>{if(original===undefined) delete globalThis[k];else globalThis[k]=original;});
  }
  await import('../public/app.js');
  assert.match(select('#title').textContent,/林知夏/);
  assert.match(select('#body').innerHTML,/identity\.name/);
  assert.equal(select('#count').textContent,'1 页');
  const name={dataset:{field:'identity.name'},type:'text',value:'新姓名'};
  select('#body').listeners.input({target:name});
  assert.match(select('#save-state').innerHTML,/待保存/);
  page.listeners.keydown({key:'s',ctrlKey:true,target:name,preventDefault(){}});
  await until(()=>select('#save-state').innerHTML.includes('已保存'));
  const [row]=await (await fetchOriginal(base+'/api/resumes')).json();
  assert.equal(row.name,'新姓名');
  assert.equal(row.version,2);
  page.listeners.click({target:{closest:()=>({dataset:{panel:'inspect'}})}});
  select('#body').listeners.input({target:{id:'terms',value:'新姓名，SQL，Rust'}});
  assert.match(select('#matches').innerHTML,/已提及 2 \/ 3/);
  assert.match(select('#matches').innerHTML,/identity\.name/);
});
