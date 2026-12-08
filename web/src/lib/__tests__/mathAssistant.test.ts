import { describe, it, expect } from 'vitest';
import {
    extractMathQuery,
    filterMathSnippets,
    applyMathSnippet,
    navigateMathCursor,
    MATH_SNIPPETS,
} from '../mathAssistant';

describe('extractMathQuery', () => {
    it('extracts backslash commands including empty backslash', () => {
        expect(extractMathQuery('\\', 1)).toEqual({ start: 0, end: 1, query: '', hasBackslash: true });
        expect(extractMathQuery('x + \\fr', 7)).toEqual({ start: 4, end: 7, query: 'fr', hasBackslash: true });
    });

    it('extracts plain words of 2+ letters after boundaries', () => {
        expect(extractMathQuery('Bruch', 5)).toEqual({ start: 0, end: 5, query: 'Bruch', hasBackslash: false });
        expect(extractMathQuery('1 + wu', 6)).toEqual({ start: 4, end: 6, query: 'wu', hasBackslash: false });
    });

    it('does not trigger on single-letter variables without backslash', () => {
        expect(extractMathQuery('x', 1)).toBeNull();
        expect(extractMathQuery('a + b', 5)).toBeNull();
    });
});

describe('filterMathSnippets', () => {
    it('matches German colloquial aliases', () => {
        expect(filterMathSnippets('Bruch', false)[0]?.id).toBe('frac');
        expect(filterMathSnippets('Wurzel', false)[0]?.id).toBe('sqrt');
        expect(filterMathSnippets('größergleich', false)[0]?.id).toBe('geq');
        expect(filterMathSnippets('Summe', false)[0]?.id).toBe('sum');
    });

    it('matches LaTeX prefixes with backslash', () => {
        expect(filterMathSnippets('fr', true)[0]?.id).toBe('frac');
        expect(filterMathSnippets('', true).length).toBe(8);
    });
});

describe('applyMathSnippet', () => {
    it('expands template and places cursor at $1', () => {
        const frac = MATH_SNIPPETS.find((s) => s.id === 'frac')!;
        expect(applyMathSnippet('1 + bruch', 4, 9, frac)).toEqual({
            code: '1 + \\frac{}{}',
            cursor: 10,
        });

        const sqrt = MATH_SNIPPETS.find((s) => s.id === 'sqrt')!;
        expect(applyMathSnippet('\\sq', 0, 3, sqrt)).toEqual({
            code: '\\sqrt{}',
            cursor: 6,
        });

        const sum = MATH_SNIPPETS.find((s) => s.id === 'sum')!;
        expect(applyMathSnippet('summe', 0, 5, sum)).toEqual({
            code: '\\sum_{}^{} ',
            cursor: 6,
        });
    });
});

describe('navigateMathCursor (Tab / Shift+Tab)', () => {
    it('navigates forward and backward across \\frac{1}{2}', () => {
        const code = '\\frac{1}{2}';
        expect(navigateMathCursor(code, 6, 'next', 'tab')).toBe(9);  // {1} -> {2}
        expect(navigateMathCursor(code, 9, 'next', 'tab')).toBe(11); // {2} -> after }
        expect(navigateMathCursor(code, 11, 'next', 'tab')).toBeNull(); // exit right

        expect(navigateMathCursor(code, 11, 'prev', 'tab')).toBe(10); // into end of {2}
        expect(navigateMathCursor(code, 10, 'prev', 'tab')).toBe(7);  // into end of {1}
        expect(navigateMathCursor(code, 7, 'prev', 'tab')).toBe(0);   // before \frac
        expect(navigateMathCursor(code, 0, 'prev', 'tab')).toBeNull(); // exit left
    });

    it('navigates across \\sum_{i=1}^{n} x', () => {
        const code = '\\sum_{i=1}^{n} x';
        expect(navigateMathCursor(code, 6, 'next', 'tab')).toBe(12); // _{i=1} -> ^{n}
        expect(navigateMathCursor(code, 12, 'next', 'tab')).toBe(14); // ^{n} -> after }
        expect(navigateMathCursor(code, 14, 'next', 'tab')).toBe(16); // end of code
    });

    it('navigates nested \\frac{\\sqrt{x}}{2}', () => {
        const code = '\\frac{\\sqrt{x}}{2}';
        expect(navigateMathCursor(code, 12, 'next', 'tab')).toBe(14); // exits \sqrt{x} into outer { }
        expect(navigateMathCursor(code, 14, 'next', 'tab')).toBe(16); // exits outer { } into {2}
    });

    it('navigates matrix cells with & and \\\\', () => {
        const code = '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}';
        const afterA = code.indexOf(' a ') + 2;
        const posB = code.indexOf(' b ') + 1;
        const posC = code.indexOf(' c ') + 1;
        const posD = code.indexOf(' d ') + 1;
        expect(navigateMathCursor(code, afterA, 'next', 'tab')).toBe(posB);
        expect(navigateMathCursor(code, posB + 1, 'next', 'tab')).toBe(posC);
        expect(navigateMathCursor(code, posC + 1, 'next', 'tab')).toBe(posD);
    });
});

describe('navigateMathCursor (ArrowLeft / ArrowRight)', () => {
    it('steps symmetrically across \\frac{1}{2} without getting stuck inside command words', () => {
        const code = '\\frac{1}{2}';
        const forward: Array<number | null> = [];
        let pos: number | null = 0;
        while (pos !== null) {
            pos = navigateMathCursor(code, pos, 'next', 'arrow');
            forward.push(pos);
        }
        expect(forward).toEqual([6, 7, 9, 10, 11, null]);

        const backward: Array<number | null> = [];
        pos = 11;
        while (pos !== null) {
            pos = navigateMathCursor(code, pos, 'prev', 'arrow');
            backward.push(pos);
        }
        expect(backward).toEqual([10, 9, 7, 6, 0, null]);
    });

    it('jumps over standalone commands like \\alpha + \\beta', () => {
        const code = '\\alpha + \\beta';
        expect(navigateMathCursor(code, 0, 'next', 'arrow')).toBe(6);
        expect(navigateMathCursor(code, 6, 'prev', 'arrow')).toBe(0);
        expect(navigateMathCursor(code, 9, 'next', 'arrow')).toBe(14);
        expect(navigateMathCursor(code, 14, 'prev', 'arrow')).toBe(9);
    });
});
