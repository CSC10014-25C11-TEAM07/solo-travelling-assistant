import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getDestinationInsights,
  getNextInsightIndex,
  INSIGHT_AUTO_SWIPE_MS,
} from '../src/utils/destination-insights.ts';

test('INSIGHT_AUTO_SWIPE_MS is configured to 10 seconds (10000ms)', () => {
  assert.equal(INSIGHT_AUTO_SWIPE_MS, 10_000);
});

test('getDestinationInsights provides both general information and fun facts for curated destinations', () => {
  for (const id of ['dalat', 'danang', 'hoian', 'phuquoc', 'hanoi', 'hcmc', 'nhatrang', 'sapa']) {
    const slides = getDestinationInsights({ destination_id: id, name: id });
    assert.ok(slides.length >= 4, `${id} should have at least 4 insight slides`);
    assert.ok(
      slides.some(s => s.kind === 'GENERAL'),
      `${id} must include GENERAL info slides`
    );
    assert.ok(
      slides.some(s => s.kind === 'FUN_FACT'),
      `${id} must include FUN_FACT slides`
    );
  }
});

test('getDestinationInsights gracefully builds destination-agnostic slides for any worldwide city', () => {
  const custom = getDestinationInsights({
    destination_id: 'kyoto-jp',
    name: 'Kyoto',
    region: 'Kansai',
    country: 'Nhật Bản',
    tagline: 'Cố đô đền chùa và rừng tre Arashiyama',
    highlights: ['Fushimi Inari', 'Arashiyama', 'Gion'],
    avg_daily_budget_vnd: 2_500_000,
  });

  assert.equal(custom.length, 3);
  assert.match(custom[0].text, /Arashiyama/);
  assert.match(custom[1].text, /Fushimi Inari/);
  assert.match(custom[2].text, /2\.5tr VNĐ/);
});

test('getNextInsightIndex wraps cleanly in both forward and backward directions', () => {
  assert.equal(getNextInsightIndex(0, 5, 1), 1);
  assert.equal(getNextInsightIndex(4, 5, 1), 0);
  assert.equal(getNextInsightIndex(0, 5, -1), 4);
  assert.equal(getNextInsightIndex(2, 0, 1), 0);
});
