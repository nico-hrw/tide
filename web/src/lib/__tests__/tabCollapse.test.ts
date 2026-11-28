import { describe, expect, it } from 'vitest';
import { rowNeed, tabsToFold, TAB_READABLE_WIDTH, TAB_GAP, TAB_RESERVED } from '../tabCollapse';

const fiveFit = 5 * (TAB_READABLE_WIDTH + TAB_GAP) + TAB_RESERVED;

describe('rowNeed', () => {
    it('needs the planned width per normal tab and a narrow edge per folded one', () => {
        expect(rowNeed(0, 0)).toBe(0);
        expect(rowNeed(5, 0)).toBe(fiveFit);
        expect(rowNeed(4, 1)).toBeLessThan(rowNeed(5, 0));
    });
});

describe('tabsToFold', () => {
    const ids = ['todos', 'cal', 'n1', 'n2', 'n3', 'n4'];
    const foldable = new Set(['n1', 'n2', 'n3', 'n4']);

    it('keeps five normal tabs in the row before anything folds', () => {
        const fiveIds = ['todos', 'cal', 'n1', 'n2', 'n3'];
        expect(tabsToFold({ ids: fiveIds, foldable, usage: {}, activeId: 'cal', available: fiveFit })).toEqual([]);
    });

    it('folds as soon as a sixth tab does not fit at the planned width', () => {
        const folded = tabsToFold({ ids, foldable, usage: {}, activeId: 'cal', available: rowNeed(5, 1) });
        expect(folded).toHaveLength(1);
    });

    it('folds the least used note tabs first, never plugin tabs', () => {
        const usage = { n1: 10, n2: 1, n3: 5, n4: 0 };
        const folded = tabsToFold({ ids, foldable, usage, activeId: 'cal', available: rowNeed(3, 3) });
        expect(folded).toEqual(['n4', 'n2', 'n3']);
        expect(folded).not.toContain('todos');
        expect(folded).not.toContain('cal');
    });

    it('never folds the active tab', () => {
        const folded = tabsToFold({ ids, foldable, usage: { n1: 9, n2: 9, n3: 9, n4: 0 }, activeId: 'n4', available: 1 });
        expect(folded).not.toContain('n4');
    });

    it('folds only as many as needed', () => {
        const folded = tabsToFold({ ids, foldable, usage: {}, activeId: 'cal', available: rowNeed(4, 2) });
        expect(folded).toHaveLength(2);
        expect(rowNeed(ids.length - folded.length, folded.length)).toBeLessThanOrEqual(rowNeed(4, 2));
    });
});
