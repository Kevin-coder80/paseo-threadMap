import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && context.parentURL?.includes('/paseo-threadMap/') && !context.parentURL.includes('/node_modules/')) {
    if (specifier.endsWith('.js')) return nextResolve(specifier.slice(0,-3)+'.ts', context);
    if (!/\.[a-z]+$/.test(specifier)) return nextResolve(specifier+'.ts', context);
  }
  return nextResolve(specifier, context);
} });
const { FileL1MetaStore, fileL1MetaStore, workspaceDataDir } = await import('../server/storage.ts');
const { default: contribute } = await import('../index.server.ts');
const fresh = async fn => { const root = await mkdtemp(join(tmpdir(),'tm-l1-')); try { await fn(new FileL1MetaStore(root),root); } finally { await rm(root,{recursive:true,force:true}); } };
const files = async root => readdir(workspaceDataDir('h','w',root));
const target = root => join(workspaceDataDir('h','w',root),'graph-meta.v1.json');
const branch = {edgeId:'edge',kind:'branch',fromCardId:'a',toCardId:'b',fromAgentId:'a',toAgentId:'b',branchMode:'context_branch',evidenceSource:'test'};

test('initial state and patch persist partial position merge, layout backup, focus and camera', async () => fresh(async (s,root) => {
  assert.deepEqual(await s.read('h','w'),{layout:{positions:{},collapsedCardIds:[]},camera:null,branchEdges:[],metaRevision:0,metaHealth:'ok'});
  const patch={positions:{a:{x:10,y:20}},collapsedCardIds:['a'],focusAgentId:'agent',layoutBackup:{a:{x:2,y:3}},camera:{x:3,y:4,zoom:0.8}};
  const first=await s.savePatch('h','w',0,patch); assert.equal(first.metaRevision,1); assert.ok(first.savedAt);
  await s.savePatch('h','w',1,{positions:{b:{x:40,y:50}},focusAgentId:null});
  const state=await new FileL1MetaStore(root).read('h','w');
  assert.deepEqual(state.layout,{positions:{a:{x:10,y:20},b:{x:40,y:50}},collapsedCardIds:['a'],focusAgentId:null,layoutBackup:{a:{x:2,y:3}}});
  assert.deepEqual(state.camera,patch.camera); assert.equal(state.metaRevision,2);
  assert.equal((await stat(target(root))).mode & 0o777,0o600);
  assert.equal((await stat(workspaceDataDir('h','w',root))).mode & 0o777,0o700);
  assert.equal((await s.read('h','other')).metaRevision,0);
  await s.addBranchEdge('h','w',branch); assert.deepEqual((await s.read('h','w')).branchEdges,[branch]);
}));

test('multiple instances serialize same workspace and conflicts never overwrite', async () => fresh(async (s,root) => {
  const other=new FileL1MetaStore(root);
  const results=await Promise.allSettled([s.savePatch('h','w',0,{positions:{a:{x:1,y:1}}}),other.savePatch('h','w',0,{positions:{b:{x:2,y:2}}}),s.savePatch('h','w',1,{collapsedCardIds:['a']})]);
  assert.equal(results[0].status,'fulfilled'); assert.equal(results[1].status,'rejected');
  assert.equal(results[1].reason.code,'REVISION_CONFLICT'); assert.equal(results[1].reason.currentRevision,1);
  assert.equal(results[2].status,'fulfilled');
  const state=await s.read('h','w'); assert.equal(state.metaRevision,2); assert.deepEqual(state.layout.positions,{a:{x:1,y:1}}); assert.deepEqual(state.layout.collapsedCardIds,['a']);
}));

test('backups rotate and explicit restore selects latest valid backup', async () => fresh(async (s,root) => {
  for(let i=0;i<8;i++) await s.savePatch('h','w',i,{positions:{a:{x:i,y:0}}});
  let backups=(await files(root)).filter(x=>x.includes('.bak.')); assert.equal(backups.length,5);
  const restored=await s.restoreLatestBackup('h','w'); const state=await s.read('h','w');
  assert.equal(state.layout.positions.a.x,6); assert.ok(restored.metaRevision>8); assert.equal(state.metaRevision,restored.metaRevision);
  backups=(await files(root)).filter(x=>x.includes('.bak.')); assert.equal(backups.length,5);
}));

test('invalid JSON and invalid schema preserve source, isolate once and block writes until explicit recovery', async () => fresh(async (s,root) => {
  await s.savePatch('h','w',0,{positions:{a:{x:9,y:3}}}); await s.savePatch('h','w',1,{collapsedCardIds:['a']});
  for (const broken of ['{broken',JSON.stringify({schemaVersion:1,metaRevision:-1})]) {
    await writeFile(target(root),broken);
    const before=(await files(root)).filter(x=>x.includes('.corrupted.')).length;
    for(let i=0;i<2;i++) {const state=await s.read('h','w'); assert.equal(state.metaHealth,'corrupted'); assert.deepEqual(state.layout,{positions:{},collapsedCardIds:[]});}
    assert.equal(await readFile(target(root),'utf8'),broken);
    assert.equal((await files(root)).filter(x=>x.includes('.corrupted.')).length,before+1);
    await assert.rejects(s.savePatch('h','w',0,{}),{code:'STORAGE_READONLY'});
    assert.equal(await readFile(target(root),'utf8'),broken);
    await s.restoreLatestBackup('h','w'); assert.equal((await s.read('h','w')).metaHealth,'ok');
  }
}));

test('reset preserves healthy backup or corrupt isolation and clears organization state', async () => fresh(async (s,root) => {
  await s.savePatch('h','w',0,{positions:{a:{x:1,y:2}},layoutBackup:{a:{x:3,y:4}}});
  await s.savePatch('h','w',1,{layoutBackup:null});
  assert.equal((await s.read('h','w')).layout.layoutBackup,undefined);
  const reset=await s.resetMeta('h','w');
  assert.ok(reset.metaRevision>2); assert.deepEqual((await s.read('h','w')).layout,{positions:{},collapsedCardIds:[]});
  assert.ok((await files(root)).some(n=>n.includes('.bak.')));
  await writeFile(target(root),'{broken');
  const second=await s.resetMeta('h','w');
  assert.ok(second.metaRevision>0); assert.equal((await s.read('h','w')).metaHealth,'ok');
  const names=(await files(root)).filter(n=>n.includes('.corrupted.'));
  assert.ok(names.length); assert.ok((await Promise.all(names.map(n=>readFile(join(workspaceDataDir('h','w',root),n),'utf8')))).includes('{broken'));
}));

test('agent layouts, cameras, revisions, backups and resets are isolated from each other and workspace', async () => fresh(async (s) => {
  await s.savePatch('h','w',0,{positions:{legacy:{x:9,y:9}},camera:{x:9,y:9,zoom:1}});
  await s.savePatch('h','w',0,{positions:{a:{x:1,y:2}},camera:{x:1,y:2,zoom:0.5}},'agent-a');
  await s.savePatch('h','w',0,{positions:{b:{x:3,y:4}},camera:{x:3,y:4,zoom:0.8}},'agent-b');
  await s.savePatch('h','w',1,{positions:{a:{x:7,y:8}}},'agent-a');
  await s.restoreLatestBackup('h','w','agent-a');
  assert.deepEqual((await s.read('h','w','agent-a')).layout.positions,{a:{x:1,y:2}});
  assert.deepEqual((await s.read('h','w','agent-b')).camera,{x:3,y:4,zoom:0.8});
  await s.resetMeta('h','w','agent-a');
  assert.deepEqual((await s.read('h','w','agent-a')).layout.positions,{});
  assert.deepEqual((await s.read('h','w','agent-b')).layout.positions,{b:{x:3,y:4}});
  assert.deepEqual((await s.read('h','w')).layout.positions,{legacy:{x:9,y:9}});
}));

test('registered save-layout and get-graph roundtrip against isolated L1', async () => fresh(async (s,root) => {
  const handlers=new Map(); const dispose=contribute({handle:(contract,handler)=>handlers.set(contract.name,handler),addHook:()=>()=>{},registerSettings:()=>({})});
  const save=fileL1MetaStore.savePatch, read=fileL1MetaStore.read, reset=fileL1MetaStore.resetMeta, restore=fileL1MetaStore.restoreLatestBackup, home=process.env.HOME;
  process.env.HOME=root;
  fileL1MetaStore.savePatch=s.savePatch.bind(s); fileL1MetaStore.read=s.read.bind(s); fileL1MetaStore.resetMeta=s.resetMeta.bind(s); fileL1MetaStore.restoreLatestBackup=s.restoreLatestBackup.bind(s);
  const ctx={paseo:{hosts:{list:async()=>({self:{serverId:'h'}})},workspaces:{ref:id=>({refresh:async()=>id==='w'?{id}:null})},agents:{list:async()=>({entries:[],pageInfo:{nextCursor:null}})}}};
  try {
    assert.ok(handlers.has('threadmap.save-layout'));
    await assert.rejects(handlers.get('threadmap.save-layout')({workspaceId:'bad',expectedRevision:0,patch:{}},ctx));
    const patch={positions:{a:{x:1,y:2}},collapsedCardIds:['a'],camera:{x:8,y:9,zoom:1}};
    assert.equal((await handlers.get('threadmap.save-layout')({workspaceId:'w',expectedRevision:0,patch},ctx)).metaRevision,1);
    const graph=await handlers.get('threadmap.get-graph')({workspaceId:'w'},ctx);
    assert.deepEqual(graph.layout.positions,patch.positions); assert.deepEqual(graph.layout.collapsedCardIds,patch.collapsedCardIds); assert.deepEqual(graph.camera,patch.camera);
    await assert.rejects(handlers.get('threadmap.recover-meta')({workspaceId:'bad',action:'reset_meta'},ctx));
    const resetResult=await handlers.get('threadmap.recover-meta')({workspaceId:'w',action:'reset_meta'},ctx);
    assert.ok(resetResult.metaRevision>1); assert.deepEqual((await s.read('h','w')).layout.positions,{});
    await handlers.get('threadmap.recover-meta')({workspaceId:'w',action:'restore_backup'},ctx);
    assert.deepEqual((await s.read('h','w')).layout.positions,patch.positions);
  } finally { fileL1MetaStore.savePatch=save; fileL1MetaStore.read=read; fileL1MetaStore.resetMeta=reset; fileL1MetaStore.restoreLatestBackup=restore; if (home === undefined) delete process.env.HOME; else process.env.HOME=home; await dispose(); }
}));
