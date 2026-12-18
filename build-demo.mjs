// Inline only the four showcase files, never the personal application databases.
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const read=name=>readFileSync(new URL('./showcase/'+name,import.meta.url),'utf8')
const mark='data:image/svg+xml;base64,'+Buffer.from(read('lab.svg')).toString('base64')
const html=read('index.html').replaceAll('./lab.svg',mark)
  .replace('<link rel="stylesheet" href="./style.css">',()=>'<style>\n'+read('style.css')+'\n</style>')
  .replace('<script defer src="./main.js"></script>','')
  .replace('</body>',()=>'<script>\n'+read('main.js').replace(/<\/script/gi,'<\\/script')+'\n</script></body>')
assert.ok(!html.includes('src="./')&&!html.includes('href="./'))
assert.ok(html.includes('<style>') && html.includes('showProject(0)'))
const out=resolve(process.argv[2]||'Fullstack-Showcase.html')
if(!out.endsWith('.html'))throw new Error('Expected an HTML output path')
writeFileSync(out,html,{flag:'wx'})
console.log('已生成独立交互展示页',out)
