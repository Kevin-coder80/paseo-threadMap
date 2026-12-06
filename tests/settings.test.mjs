import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'react-native' && context.parentURL?.endsWith('/client/web.ts')) return { url: 'data:text/javascript,export const Platform={OS:"web"};export const Linking={}', shortCircuit: true };
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/paseo-threadMap/')) return next(specifier.slice(0, -3) + '.ts', context);
  return next(specifier, context);
}});
import { findSvgIconProblem } from '@getpaseo/plugin';
import { THREADMAP_ICON_SVG } from '../shared/icon.ts';
import {
  DEFAULT_THREADMAP_SETTINGS,
  ThreadMapSettingsSchema,
  cardDimensionsForSize,
  fontMetricsForSize,
  threadMapSettings,
} from '../shared/settings.ts';

test('settings schema provides safe defaults and validates bounds', () => {
  assert.equal(threadMapSettings.id, 'preferences');
  assert.equal(threadMapSettings.scope, 'host');
  assert.equal(threadMapSettings.version, 1);
  assert.deepEqual(ThreadMapSettingsSchema.parse({}), DEFAULT_THREADMAP_SETTINGS);
  assert.equal(DEFAULT_THREADMAP_SETTINGS.fontSize, 'md');
  assert.equal(DEFAULT_THREADMAP_SETTINGS.cardSize, 'standard');
  assert.equal(DEFAULT_THREADMAP_SETTINGS.wheelZoomMode, 'modifier');
  assert.equal(DEFAULT_THREADMAP_SETTINGS.genUiRenderMode, 'auto');
  assert.equal(DEFAULT_THREADMAP_SETTINGS.defaultHandoffScope, 'full_until_turn');
  assert.equal(DEFAULT_THREADMAP_SETTINGS.defaultRecentTurnCount, 3);
  assert.equal(ThreadMapSettingsSchema.safeParse({ defaultRecentTurnCount: 0 }).success, false);
  assert.equal(ThreadMapSettingsSchema.safeParse({ defaultRecentTurnCount: 51 }).success, false);
  assert.equal(ThreadMapSettingsSchema.safeParse({ fontSize: 'huge' }).success, false);
});

test('font and card size presets scale monotonically', () => {
  const sm = fontMetricsForSize('sm'), md = fontMetricsForSize('md'), lg = fontMetricsForSize('lg'), xl = fontMetricsForSize('xl');
  assert.ok(sm.bodyFontSize < md.bodyFontSize && md.bodyFontSize < lg.bodyFontSize && lg.bodyFontSize < xl.bodyFontSize);
  assert.ok(sm.bodyLineHeight < md.bodyLineHeight && md.bodyLineHeight < lg.bodyLineHeight && lg.bodyLineHeight < xl.bodyLineHeight);
  const compact = cardDimensionsForSize('compact'), standard = cardDimensionsForSize('standard'), large = cardDimensionsForSize('large');
  assert.deepEqual(compact, { width: 280, height: 210 });
  assert.deepEqual(standard, { width: 320, height: 240 });
  assert.deepEqual(large, { width: 380, height: 280 });
});

test('plugin SVG icon passes Paseo safety validation', () => {
  assert.equal(findSvgIconProblem(THREADMAP_ICON_SVG), null);
});
