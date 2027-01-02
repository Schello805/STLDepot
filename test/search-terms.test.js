import { it } from 'node:test';
import assert from 'node:assert/strict';
import { searchPatterns } from '../server/utils/searchTerms.js';

it('expands German and English search terms and preserves literal wildcards', () => {
  assert.ok(searchPatterns('Krippe')[0].includes('%nativity%'));
  assert.ok(searchPatterns('screw')[0].includes('%Schraube%'));
  assert.deepEqual(searchPatterns('abc_%'), [['%abc\\_\\%%']]);
  assert.equal(searchPatterns('rote Schraube').length, 2);
});
