// Exercise separate SQLite connections, not just one event loop and one HTTP server.
import {Worker, isMainThread, parentPort, workerData} from 'node:worker_threads';
import {mkdtempSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {openStore} from '../lib/store.mjs';

const fixedNow = Date.parse('2026-03-02T00:00:00Z');
const seed = {service:'design',start:fixedNow+3_600_000,zone:'Asia/Shanghai',name:'访客',email:'demo@example.org'};
if (!isMainThread) {
  const store = openStore(workerData.file,()=>fixedNow);
  const gate = new Int32Array(workerData.gate);
  parentPort.postMessage('ready');
  Atomics.wait(gate,0,0,10_000);
  let status;
  try {
    store.create({...seed, start:workerData.start, name:'访客'+workerData.id});
    status=201;
  } catch (err) {
    if (err.status!==409) throw err;
    status=409;
  } finally { store.close(); }
  parentPort.postMessage(status);
}
export async function race(count = 8, budget = false) {
  const dir=mkdtempSync(join(tmpdir(),'slotly-race-'));
  const file=join(dir,'race.sqlite');
  const gate=new Int32Array(new SharedArrayBuffer(4));
  const workers=[];
  const store=openStore(file,()=>fixedNow);
  let ready=0;
  try {
    if (budget) store.updateSchedule({...store.schedule(),daily:60,gap:0});
    const choices = store.available(seed.service,seed.zone).slots;
    const results=await Promise.all(Array.from({length:count},(_,id)=>new Promise((resolve,reject)=>{
      const start=budget ? choices[id].start : seed.start;
      const worker=new Worker(new URL(import.meta.url),{workerData:{id,file,start,gate:gate.buffer}});
      workers.push(worker);
      let status;
      worker.on('message',value=>{
        if (value==='ready') {
          if (++ready===count) {
            Atomics.store(gate,0,1);
            Atomics.notify(gate,0);
          }
        } else status=value;
      });
      worker.on('error',reject);
      worker.on('exit',code=>code===0 ? resolve(status) : reject(new Error('worker exited with '+code)));
    })));
    return {requests:count,created:results.filter(v=>v===201).length,conflicts:results.filter(v=>v===409).length,rows:store.list().length};
  } finally {
    Atomics.store(gate,0,1);
    Atomics.notify(gate,0);
    await Promise.all(workers.map(worker=>worker.terminate()));
    store.close();
    rmSync(dir,{recursive:true,force:true});
  }
}
if (isMainThread && process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const budget=process.argv.includes('--budget');
  const expected=budget?2:1;
  const result=await race(8,budget);
  console.log(JSON.stringify(result));
  if (result.created!==expected || result.conflicts!==result.requests-expected || result.rows!==expected) process.exitCode=1;
}
