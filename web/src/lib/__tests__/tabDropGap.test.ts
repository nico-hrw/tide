import { describe, expect, it } from 'vitest';
import { resolveDrop, type RowBox } from '../tabLayout';

// a and b share a group (4 px gap), c is in its own group 40 px to the right.
const rows: RowBox[] = [
  {
    top: 0,
    bottom: 34,
    tabs: [
      { id: 'a', left: 0, right: 100, group: 0 },
      { id: 'b', left: 104, right: 204, group: 0 },
      { id: 'c', left: 244, right: 344, group: 1 },
    ],
  },
];

describe('drop in the gap between tabs', () => {
  it('lands right next to the tab on the left when the pointer is in its half of the gap', () => {
    expect(resolveDrop(rows, 'x', 101, 17)).toEqual({ kind: 'after', ref: 'a' });
  });
  it('lands right next to the tab on the right when the pointer is in its half of the gap', () => {
    expect(resolveDrop(rows, 'x', 106, 17)).toEqual({ kind: 'before', ref: 'b' });
  });
  it('makes a new group beside the left group when the gap is between groups', () => {
    expect(resolveDrop(rows, 'x', 210, 17)).toEqual({ kind: 'groupAfter', ref: 'b' });
    expect(resolveDrop(rows, 'x', 238, 17)).toEqual({ kind: 'groupBefore', ref: 'c' });
  });
});
