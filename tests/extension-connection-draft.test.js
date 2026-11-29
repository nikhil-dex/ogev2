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
    if (!nodes.has(id)) nodes.set(id,{value:id==='category'?'Browser':'',handlers:{},classList:{toggle(){}},setAttribute(){},replaceChildren(){},addEventListener(name,fn){const previous=this.handlers[name];this.handlers[name]=(...args)=>{previous?.(...args);return fn(...args);};},dispatchEvent(event){return this.handlers[event.type]?.(event);}});
    return nodes.get(id);
  };
  const ctx={document:{getElementById:node},chrome:{storage:{local:store(local),session:store(session)},permissions:{contains:async()=>true}},window:{confirm:()=>true},URL,Event:class Event{constructor(type){this.type=type;} }};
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

test('fresh extension defaults to production without storing an unauthorized connection',async()=>{
 const local={},session={};
 const ui=await mount(local,session);
 assert.equal(ui.node('baseUrl').value,'https://oge.noyau.in');
 assert.equal(ui.node('connectionOrigin').textContent,'https://oge.noyau.in');
 assert.equal(ui.node('connectPanel').hidden,false);
 assert.deepEqual(local,{});
 assert.deepEqual(session,{});
 assert.throws(()=>vm.runInContext('getConnection()',ui.ctx),/Sign in to Oge/);
});
test('existing custom connection remains intact until explicitly replaced',async()=>{
 const local={baseUrl:'https://example.com',token:'oge_'+'c'.repeat(45)},session={};
 let ui=await mount(local,session);
 assert.equal(ui.node('baseUrl').value,local.baseUrl);
 ui.node('useDefaultWebsite').handlers.click();
 ui=await mount(local,session);
 assert.equal(ui.node('baseUrl').value,'https://oge.noyau.in');
 assert.equal(ui.node('token').value,'');
 assert.equal(vm.runInContext('getConnection().origin',ui.ctx),'https://example.com');
 await ui.node('resetExtension').handlers.click();
 assert.equal(ui.node('baseUrl').value,'https://oge.noyau.in');
 assert.deepEqual(local,{});
 assert.deepEqual(session,{});
});

test('account popup displays the appropriate connection controls',async()=>{
 const local={},session={};
 let ui=await mount(local,session);
 assert.equal(ui.node('accountHeading').textContent,'Welcome to Oge.');
 assert.equal(ui.node('connectionBadge').textContent,'Signed out');
 assert.equal(ui.node('signInExtension').hidden,false);
 assert.equal(ui.node('signOutExtension').hidden,true);
 Object.assign(local,{baseUrl:'https://oge.noyau.in',token:'oge_'+'a'.repeat(45),extensionAccount:{name:'Study account',storage:'github'}});
 ui=await mount(local,session);
 assert.equal(ui.node('accountHeading').textContent,'Your workspace.');
 assert.equal(ui.node('accountState').textContent,'Study account · github');
 assert.equal(ui.node('connectionBadge').textContent,'Connected');
 assert.equal(ui.node('signInExtension').textContent,'Reconnect account →');
 assert.equal(ui.node('signOutExtension').hidden,false);
 await ui.node('signOutExtension').handlers.click();
 assert.equal(ui.node('connectionBadge').textContent,'Signed out');
 assert.equal(ui.node('signOutExtension').hidden,true);
});
