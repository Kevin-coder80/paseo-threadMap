import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'react-native' && context.parentURL?.endsWith('/client/web.ts')) return { url: 'data:text/javascript,export const Platform = globalThis.__quotePlatform; export const Linking = {}', shortCircuit: true };
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/paseo-threadMap/')) return next(specifier.slice(0, -3) + '.ts', context);
  return next(specifier, context);
} });
globalThis.__quotePlatform = { OS: 'web' };
const { getActiveSelectionText } = await import('../client/web.ts');
const { formatQuote } = await import('../client/state/branchFlow.ts');

test('引用按行格式化，保留空行', () => {
  assert.equal(formatQuote(' 引用\n第二行 '), '> 引用\n> 第二行\n\n');
});
test('仅读取容器内选区，截断且非 web 安全返回', () => {
  const inside = {}, outside = {};
  const selection = { isCollapsed: false, anchorNode: inside, focusNode: inside, toString: () => ' ' + '字'.repeat(1200) + ' ' };
  const ref = { current: { contains: node => node === inside, ownerDocument: { getSelection: () => selection } } };
  assert.equal(getActiveSelectionText(ref).length, 1000);
  selection.focusNode = outside;
  assert.equal(getActiveSelectionText(ref), '');
  globalThis.__quotePlatform.OS = 'ios';
  assert.equal(getActiveSelectionText(ref), '');
});
