import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WorkspaceGuard, ClientDetailCache } from '../client/state/workspaceGuard.ts';

test('late responses are fenced by host, workspace and generation', () => {
  const guard = new WorkspaceGuard('h1', 'w1');
  const first = guard.snapshot(); assert.equal(guard.isCurrent(first), true);
  guard.advance('h1', 'w2'); assert.equal(guard.isCurrent(first), false);
  const second = guard.snapshot(); guard.advance('h2', 'w2'); assert.equal(guard.isCurrent(second), false);
  const third = guard.snapshot(); guard.advance(); assert.equal(guard.isCurrent(third), false);
  guard.advance('h1', 'w1'); assert.equal(guard.isCurrent(first), false);
});
test('LRU respects both limits and scoped clear', () => {
  const cache = new ClientDetailCache(1024, 2);
  cache.set('a','1','one'); cache.set('a','2','two'); cache.get('a','1'); cache.set('b','3','three');
  assert.equal(cache.get('a','2'), undefined); assert.equal(cache.get('a','1'), 'one');
  cache.clear('a'); assert.equal(cache.get('a','1'), undefined); assert.equal(cache.get('b','3'), 'three');
  cache.clear(); assert.equal(cache.get('b','3'), undefined);
  const small = new ClientDetailCache(50, 64); small.set('a','x','x'.repeat(100)); assert.equal(small.get('a','x'), undefined);
  const count = new ClientDetailCache(); for (let i=0;i<65;i++) count.set('w',String(i),'x');
  assert.equal(count.get('w','0'), undefined); assert.equal(count.get('w','64'), 'x');
  const bytes = new ClientDetailCache(); bytes.set('w','large','x'.repeat(5*1024*1024)); assert.equal(bytes.get('w','large'), undefined);
});
