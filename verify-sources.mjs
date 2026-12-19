// Offline consistency check. The GitHub blob IDs record a separate online review.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const read = name => readFileSync(new URL(name, import.meta.url),'utf8')
const refs = JSON.parse(read('integration/source-links.json'))
const guide = read('原作源码导读.md')
const script = read('showcase/main.js')
assert.ok(read('Fullstack-Showcase.html').includes(script), '独立展示页与 main.js 不一致，请重新构建')
const links = Array.from(guide.matchAll(/\]\(([^)]+)\)/g), m=>m[1])
const remote = links.filter(url=>url.includes('/blob/'))
assert.equal(refs.length,15)
assert.equal(new Set(remote).size,15)
assert.deepEqual(remote.sort(),refs.map(r=>r.url).sort())
let count=0
for(const link of links.filter(s=>!s.startsWith('https://'))){
  const [file,range] = link.split('#')
  const lines = read(file).trimEnd().split('\n')
  if(range){
    const [,a,b] = range.match(/^L(\d+)-L(\d+)$/)
    assert.ok(+a>0 && +a<=+b && +b<=lines.length,link)
  }
  count++
}
for(const r of refs){
  assert.match(r.ref,/^[a-f0-9]{40}$/)
  assert.match(r.blob,/^[a-f0-9]{40}$/)
  assert.equal(r.lines,r.end_line-r.start_line+1)
  const path = r.path.split('/').map(encodeURIComponent).join('/')
  assert.equal(r.url,`https://github.com/${r.repository_full_name}/blob/${r.ref}/${path}#L${r.start_line}-L${r.end_line}`)
}
for(const hostname of ['127.0.0.1','demo.example']){
  const nodes = new Map()
  const querySelector = key=>{
    if(!nodes.has(key))nodes.set(key,{children:Array.from({length:5},()=>({focus(){}})),focus(){}})
    return nodes.get(key)
  }
  runInNewContext(script,{document:{querySelector,documentElement:{style:{setProperty(){}}}},location:{hostname,port:hostname==='127.0.0.1'?'4172':''}})
  for(const [i,dir] of ['flowcrm','slotly','pulse','orbit','folio'].entries()){
    querySelector('#pick').onclick({target:{closest:()=>({dataset:{p:String(i)}})}})
    const detail = querySelector('#details').innerHTML
    const [repo] = read(dir+'/README.md').match(/https:\/\/github\.com\/[\w.-]+\/[\w.-]+/)
    const entries = refs.filter(r=>'https://github.com/'+r.repository_full_name===repo)
    assert.equal(entries.length,3,dir)
    assert.equal(new Set(entries.map(r=>r.ref)).size,1,dir)
    assert.ok(detail.includes('href="'+repo+'"'),dir)
    assert.ok(detail.includes('href="'+entries[2].url+'" target="_blank" rel="noopener noreferrer"'),dir)
  }
}
console.log('通过：15 个固定源码范围，'+count+' 个本地链接，5 个项目 × 2 种入口模式，独立页脚本一致。未在线请求上游。')
