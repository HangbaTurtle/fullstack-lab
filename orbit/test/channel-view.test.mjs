import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {drawTrend} from '../public/charts.js';

// Run the real front-end module. Network and clipboard are local test doubles.
let seq=0;
const summary={
  start:Date.UTC(2026,11,18,16),now:Date.UTC(2026,11,19,2),scope:'all',demoTotal:0,devices:[{label:'手机',count:3}],total:3,priorTotal:0,sources:[],
  links:[1,2].map(id=>({id,campaign:'private-key',code:'private-key-'+id,channel:'private-name-'+id,
    url:'https://example.org/customer-path?key=secret-query',title:'private-title',hits:id,demoHits:0,active:true}))
};
async function setup(t,hash){
  const nodes=new Map(),listeners={},calls=[],copies=[];
  const get=s=>{
    if(!nodes.has(s))nodes.set(s,{
      setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]},
      select(){},showModal(){this.open=true},close(){this.open=false}
    });
    return nodes.get(s);
  };
  const control={};
  const mock={
    location:{hash},document:{querySelector:get,querySelectorAll:()=>[],addEventListener:(k,fn)=>listeners[k]=fn},
    history:{pushState(){}},window:{addEventListener(){},scrollTo(){}},ResizeObserver:class{observe(){}disconnect(){}},
    navigator:{clipboard:{writeText:async text=>copies.push(text)}},
    fetch:async path=>{
      calls.push(path);
      const {pathname,searchParams:q}=new URL(path,'http://localhost');
      if(control.missing && q.has('link'))return Response.json({error:'missing'},{status:404});
      if(control.fail)return Response.json({error:'failed'},{status:500});
      if(q.get('excludeBots')==='1' && control.wait)await control.wait;
      return Response.json(pathname==='/api/visits'?{total:0,size:30,page:1,entries:[]}:
        {...summary,scope:q.get('scope'),excludeBots:q.get('excludeBots')==='1'});
    }
  };
  for(const [key,value] of Object.entries(mock)){
    const old=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key]});
  }
  await import('../public/app.js?test='+(++seq));
  await new Promise(resolve=>setImmediate(resolve));
  const click=(action,id='1')=>listeners.click({target:{closest:s=>s==='button'?{dataset:{action,id}}:null}});
  const change=(id,value)=>listeners.change({target:{id,value,checked:value}});
  return {click,change,get,calls,control,copies};
}

test('简报默认隐藏名称，勾选与取消时复制内容一致，渠道卡片不展示目标路径和查询参数',async t=>{
  const p=await setup(t,'#groups');
  assert.match(p.get('#view').innerHTML,/example.org/);
  assert.doesNotMatch(p.get('#view').innerHTML,/secret-query|customer-path/);
  await p.change('excludeBots',true);
  await p.click('report');
  const dialog=p.get('#modal');
  assert.equal(dialog.open,true);
  assert.doesNotMatch(dialog.innerHTML,/private-|secret-query|example\.org/);
  await p.get('#copyNow').onclick();
  assert.match(p.copies[0],/入口 2  2 次，占 66.7%/);
  assert.match(p.copies[0],/已排除识别为机器人的请求/);
  for(const checked of [true,false]){
    p.get('#showNames').onchange({target:{checked}});
    await p.get('#copyNow').onclick();
    assert.equal(p.copies.at(-1),p.get('#clip').value);
  }
  assert.match(p.copies[1],/private-title/);
  assert.match(p.copies[1],/private-name-2/);
  assert.equal(p.copies[2],p.copies[0]);
  assert.doesNotMatch(p.copies.join('\n'),/secret-query|example\.org|private-key/);
});

test('切换范围时旧导出不可用，迟到响应不覆盖较新条件，失败不保留旧下载链接',async t=>{
  const p=await setup(t,'#logs'),csv=p.get('#csv');
  assert.match(csv.href,/excludeBots=0/);
  let release;
  p.control.wait=new Promise(resolve=>{release=resolve});
  const slow=p.change('excludeBots',true);
  assert.equal(csv.href,undefined);
  assert.equal(p.get('#view').inert,true);
  await p.change('excludeBots',false);
  await p.change('scope','live');
  release();await slow;
  assert.match(csv.href,/scope=live&excludeBots=0/);
  assert.equal(p.get('#view').inert,false);
  await p.change('excludeBots',true);
  await p.change('pick','2');
  const q='scope=live&excludeBots=1&link=2';
  assert.ok(csv.href.includes(q));
  assert.ok(p.calls.slice(-2).every(path=>path.includes(q)));
  p.control.fail=true;
  await p.click('refresh');
  assert.equal(csv.href,undefined);
  assert.equal(csv['aria-disabled'],'true');
  assert.match(p.get('#view').innerHTML,/数据加载失败/);
});

test('已选短链被删除时不自动扩大至全部短链，明确清除后恢复当前范围的导出',async t=>{
  const p=await setup(t,'#logs');
  await p.change('scope','live');
  await p.change('excludeBots',true);
  p.control.missing=true;
  await p.change('pick','1');
  assert.match(p.get('#view').innerHTML,/短链已不存在/);
  assert.equal(p.get('#csv').href,undefined);
  assert.ok(p.calls.slice(-2).every(path=>path.includes('link=1')));
  await p.click('clear');
  assert.match(p.get('#csv').href,/scope=live&excludeBots=1$/);
  assert.doesNotMatch(readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),/id="csv"[^>]*href=/);
});

test('访问概览含设备样本时仍渲染图例与可操作趋势，导出可用',async t=>{
  const p=await setup(t,'#home');
  const html=p.get('#view').innerHTML;
  assert.match(html,/id="trend" tabindex="0"/);
  assert.match(html,/background:#26b79f[^>]*><\/i>手机/);
  assert.doesNotMatch(html,/数据加载失败/);
  assert.match(p.get('#csv').href,/^\/api\/visits\.csv/);
});

test('趋势键盘保留缩放前选点，End 到当前小时，Esc 隐藏且不拦截浏览器快捷键',t=>{
  const line={setAttribute(k,v){this[k]=v}};
  const tip={style:{},hidden:true};
  const chart={dataset:{},clientWidth:264,querySelector:q=>q==='#mark'?line:tip};
  const old=globalThis.document;
  globalThis.document={activeElement:chart};
  t.after(()=>{if(old===undefined) delete globalThis.document;else globalThis.document=old;});
  const data={current:[7,4,1,0],prior:[3,1,2,4],start:0,step:3600000,now:2.5*3600000};
  const key=(key,altKey=false)=>{
    let used=false;
    chart.onkeydown({key,altKey,preventDefault(){used=true;}});
    return used;
  };
  drawTrend(chart,data);
  assert.match(tip.innerHTML,/02:00/);
  assert.equal(key('Home'),true);
  assert.match(tip.innerHTML,/00:00/);
  key('ArrowRight');
  chart.clientWidth=600;
  drawTrend(chart,data);
  assert.match(tip.innerHTML,/01:00/);
  assert.equal(key('ArrowLeft',true),false);
  assert.equal(chart.dataset.index,1);
  key('End');
  key('ArrowRight');
  assert.match(tip.innerHTML,/02:00/);
  key('Escape');
  assert.ok(tip.hidden);
  assert.equal(line.visibility,'hidden');
});
