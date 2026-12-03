import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeOlderGraph } from '../client/state/mergeOlderGraph.ts';

const card=(id,seq,agentId='a')=>({cardId:id,agentId,seqStart:seq,seqEnd:seq,displayOrder:0});
const edge=(from,to,agentId='a')=>({edgeId:`seq:${from}->${to}`,kind:'sequential',fromCardId:from,toCardId:to,fromAgentId:agentId,toAgentId:agentId,evidenceSource:'timeline_sequence'});
test('older merge renumbers and reconnects sequential cards while preserving branch and other agent edges',()=>{
 const branch={edgeId:'branch',kind:'branch',fromCardId:'c',toCardId:'external',fromAgentId:'a',toAgentId:'b',branchMode:'context_branch',evidenceSource:'lineage'};
 const graph={cards:[card('c',3),card('d',4),card('x',1,'b'),card('y',2,'b')],edges:[edge('c','d'),edge('x','y','b'),branch],sessions:[{agentId:'a',hasOlderHistory:true,olderCursor:{epoch:'e',seq:3}},{agentId:'b'}]};
 const result={cards:[card('b',2),card('a',1)],edges:[edge('a','b')],retirements:[],hasOlder:false,nextCursor:null};
 const merged=mergeOlderGraph(graph,'a',result), ordered=merged.cards.filter(c=>c.agentId==='a');
 assert.deepEqual(ordered.map(c=>[c.cardId,c.displayOrder]),[['a',0],['b',1],['c',2],['d',3]]);
 assert.deepEqual(merged.edges.filter(e=>e.kind==='sequential'&&e.fromAgentId==='a').map(e=>[e.fromCardId,e.toCardId]),[['a','b'],['b','c'],['c','d']]);
 assert.ok(merged.edges.includes(branch)); assert.ok(merged.edges.some(e=>e.edgeId==='seq:x->y')); assert.equal(merged.sessions[0].hasOlderHistory,false);
});
