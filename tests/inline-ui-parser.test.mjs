import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInlineUiSpec, splitDetailSegments } from '../client/state/inlineUiParser.ts';

test('parseInlineUiSpec parses Card, Row, Metric, List, Button with named args', () => {
  const spec = `
Card("顶栏精简完成", [
  Row([
    Metric("类型检查", "0 错误", tone: "good"),
    Metric("测试", "157 / 157", tone: "good")
  ]),
  List([
    { title: "移除横幅", detail: "更清爽", tone: "good" }
  ]),
  Button("确认", Send("好的"), variant: "primary")
])
`;
  const nodes = parseInlineUiSpec(spec);
  assert.ok(nodes && nodes.length === 1);
  assert.equal(nodes[0].name, 'Card');
  assert.equal(nodes[0].args[0], '顶栏精简完成');
  const children = nodes[0].args[1];
  assert.equal(children.length, 3);
  assert.equal(children[0].name, 'Row');
  assert.equal(children[0].args[0][0].named.tone, 'good');
  assert.equal(children[1].name, 'List');
  assert.equal(children[1].args[0][0].title, '移除横幅');
  assert.equal(children[2].name, 'Button');
  assert.equal(children[2].named.variant, 'primary');
  assert.equal(children[2].args[1].name, 'Send');
  assert.equal(children[2].args[1].args[0], '好的');
});

test('splitDetailSegments interleaves markdown, parsed ui cards, and unsupported fallbacks', () => {
  const input = [
    '第一段说明',
    '```ui',
    'Card("摘要", [Text("内容")])',
    '```',
    '```app',
    '<div>demo</div>',
    '```',
    '```ui',
    '$n = 1\nCard("动态", [Metric("N", $n)])',
    '```',
    '收尾说明',
  ].join('\n');
  const segs = splitDetailSegments(input);
  assert.equal(segs.length, 5);
  assert.deepEqual(segs[0], { kind: 'markdown', text: '第一段说明' });
  assert.equal(segs[1].kind, 'ui');
  assert.equal(segs[1].nodes[0].name, 'Card');
  assert.equal(segs[2].kind, 'unsupported_ui');
  assert.equal(segs[3].kind, 'unsupported_ui');
  assert.deepEqual(segs[4], { kind: 'markdown', text: '收尾说明' });
});
