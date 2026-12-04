import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCardMarkdown, parseInlineMarkdown, sanitizeDetailMarkdown } from '../client/state/markdownPreview.ts';

test('parseCardMarkdown extracts headings, bullets, quotes and paragraphs', () => {
  const blocks = parseCardMarkdown('## 结论\n- 第一条\n2. 第二条\n> 引用\n\n普通段落第一行\n普通段落第二行');
  assert.deepEqual(blocks, [
    { kind: 'heading', level: 2, text: '结论' },
    { kind: 'bullet', marker: '•', text: '第一条' },
    { kind: 'bullet', marker: '2.', text: '第二条' },
    { kind: 'quote', text: '引用' },
    { kind: 'paragraph', text: '普通段落第一行 普通段落第二行' },
  ]);
});

test('parseInlineMarkdown splits bold, italic, code and links cleanly', () => {
  const segs = parseInlineMarkdown('支持 **加粗**、*斜体*、`code` 和 [链接](https://paseo.sh)');
  assert.deepEqual(segs, [
    { kind: 'text', text: '支持 ' },
    { kind: 'bold', text: '加粗' },
    { kind: 'text', text: '、' },
    { kind: 'italic', text: '斜体' },
    { kind: 'text', text: '、' },
    { kind: 'code', text: 'code' },
    { kind: 'text', text: ' 和 ' },
    { kind: 'link', text: '链接' },
  ]);
});

test('sanitizeDetailMarkdown replaces ui blocks and strips local image links when gallery is active', () => {
  const cleaned = sanitizeDetailMarkdown('正文\n\n```ui\nCard("A", [])\n```\n![图](/tmp/x.png)', true);
  assert.equal(cleaned, '正文\n\n> （含交互卡片，请在原生会话查看）');
});
