import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { lab, read, storage } from './lab.mjs'

// Deterministic independent state model. Every step checks the disk images,
// history ordering, active restore ID and absence of temporary files.
const steps = Number(process.env.GUARDIAN_STEPS ?? 40)
assert.ok(Number.isSafeInteger(steps) && steps>0 && steps<=20000)
for (const seed of [13,105,991,47369]) test('mixed changes and undo · seed '+seed, t=>{
  const f=lab(t)
  let state=seed
  const pick=n=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return Math.floor(state/4294967296*n)}
  const counts={undo:0,patch:0,bundle:0,noop:0,stale:0,drift:0}
  const history=[]
  const newline=seed===105?'\r\n':'\n'
  let bundles=['base'], disabled=[], previous, max=0
  const render=rows=>{
    const content=seed<900 ? '[ '+rows.map(id=>'{ id: '+id+', disabled: true }').join(', ')+' ]' :
      rows.map(id=>'- id: '+id+newline+'  disabled: true').join(newline)||'[]'
    return '# 样例 '+seed+newline+content+newline
  }
  const manifest=names=>'{"label":"档案","dsh":{"profile":{"bundles":'+JSON.stringify(names)+'}},"id":9007199254740993123}\n'
  writeFileSync(f.manifest,manifest(bundles))
  writeFileSync(f.patch,render(disabled))
  const note=join(f.dir,'user-work.txt')
  writeFileSync(note,'should not change')
  const started=performance.now()
  for(let i=0;i<steps;i++) {
    const tag='seed '+seed+' at '+i
    const operation=pick(10)
    const before={bundles,disabled}
    if (operation<2 && previous) {
      f.undo(history[0])
      ;({bundles,disabled}=previous)
      previous=before
      history.unshift(f.top().id)
      counts.undo++
    } else if (operation===2 && history.length>1) {
      const old=read(f.journal)
      assert.throws(()=>f.undo(history[pick(history.length-1)+1]),tag)
      assert.equal(read(f.journal),old,tag)
      counts.stale++
    } else if (operation===3 && previous) {
      const original=read(f.patch)
      writeFileSync(f.patch,original+'# later')
      assert.equal(f.top().ready,false,tag)
      assert.throws(()=>f.undo(),tag)
      assert.equal(read(f.patch),original+'# later',tag)
      writeFileSync(f.patch,original)
      counts.drift++
    } else {
      const isPatch=pick(2)===0
      const target=(isPatch?'plugin-':'@example/bundle-')+pick(12)
      const items=isPatch?disabled:bundles
      const add=!items.includes(target)
      const noop=pick(7)===0
      const enabled=(isPatch?!add:add)!==noop
      const action=isPatch?'set_plugin':(add&&!noop&&pick(3)===0?'install_bundle':'set_bundle')
      const tx=f.start(isPatch?'include:'+target:target,enabled,action)
      if (!noop) {
        const next=add?[...items,target]:items.filter(n=>n!==target)
        if (isPatch) {
          disabled=next
          writeFileSync(f.patch,render(next))
          counts.patch++
        } else {
          bundles=next
          writeFileSync(f.manifest,manifest(next))
          counts.bundle++
        }
        previous=before
        history.unshift(tx.id)
      } else counts.noop++
      storage.finish(tx)
    }
    if(history.length>5)history.length=5
    assert.equal(read(f.manifest),manifest(bundles),tag)
    assert.equal(read(f.patch),render(disabled),tag)
    assert.equal(read(note),'should not change',tag)
    const list=f.items()
    assert.deepEqual(list.map(x=>x.id),history,tag)
    assert.deepEqual(list.map(x=>x.ready),history.map((_,j)=>j===0),tag)
    assert.deepEqual(readdirSync(f.dir).sort(),['cordis.patch.yml','package.json','user-work.txt'],tag)
    if(existsSync(f.journal)) {
      assert.deepEqual(readdirSync(join(f.vault,'history')),['state.json'],tag)
      max=Math.max(max,statSync(f.journal).size)
      assert.ok(max<=4*1024*1024,tag)
    }
  }
  t.diagnostic(JSON.stringify({seed,steps,...counts,maxBytes:max,ms:Math.round(performance.now()-started)}))
})
