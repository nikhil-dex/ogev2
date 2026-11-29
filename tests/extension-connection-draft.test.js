import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../extension/popup.js',import.meta.url),'utf8');
function store(values) {
  return {get:async keys=>Object.fromEntries(keys.filter(key=>key in values).map(key=>[key,values[key]])),
    set:async data=>Object.assign(values,data),remove:async keys=>keys.forEach(key=>delete values[key])};
}
async function mount(local,session) {
  const nodes = new Map();
  const node = id => {
    if (!nodes.has(id)) nodes.set(id,{value:id==='category'?'Browser':'',handlers:{},classList:{toggle(){}},setAttribute(){},replaceChildren(){},addEventListener(name,fn){this.handlers[name]=fn;}});
    return nodes.get(id);
  };
  const ctx={document:{getElementById:node},chrome:{storage:{local:store(local),session:store(session)},permissions:{contains:async()=>true}},window:{confirm:()=>true},URL};
  vm.createContext(ctx);
  vm.runInContext(source,ctx);
  await new Promise(resolve=>setImmediate(resolve));
  return {node,ctx,input(id,value){node(id).value=value;node(id).handlers.input();}};
}
test('connection draft survives closing the popup in either input order',async()=>{
  for(const order of [['baseUrl','token'],['token','baseUrl']]){
    const local={},session={},values={baseUrl:'https://example.com',token:'oge_'+'a'.repeat(45)};
    let ui=await mount(local,session);
    ui.input(order[0],values[order[0]]);
    ui=await mount(local,session);
    assert.equal(ui.node(order[0]).value,values[order[0]]);
    ui.input(order[1],values[order[1]]);
    ui=await mount(local,session);
    assert.equal(ui.node('baseUrl').value,values.baseUrl);
    assert.equal(ui.node('token').value,values.token);
    assert.deepEqual(local,{});
    await ui.node('saveSettings').handlers.click();
    assert.equal(local.baseUrl,values.baseUrl);
    assert.equal(local.token,values.token);
    assert.deepEqual(session,{});
  }
});
test('draft changes do not alter active connection and reset clears both stores',async()=>{
  const local={baseUrl:'https://example.com',token:'oge_'+'b'.repeat(45)},session={};
  let ui=await mount(local,session);
  ui.input('baseUrl','https://other.example');
  ui.input('token','');
  ui=await mount(local,session);
  assert.equal(ui.node('token').value,'');
  assert.equal(vm.runInContext('getConnection().origin',ui.ctx),'https://example.com');
  await ui.node('resetExtension').handlers.click();
  assert.deepEqual(local,{});
  assert.deepEqual(session,{});
});
