import { describe, it, expect } from 'vitest';
import { parseFormula } from '../parser';
import { evaluate } from '../evaluate';
import { formatResult } from '../format';
import { inlineDefinitionsInText, parseInlineDefinition } from '../scope';

const show = (expr: string) =>
  formatResult(evaluate(parseFormula(expr), { cell: () => '', variable: () => undefined, userFunction: () => undefined }));

describe('inline definitions ==name -> expr==', () => {
  it('parses a local and a global definition', () => {
    expect(parseInlineDefinition('a -> 3')).toEqual({ name: 'a', expr: '3', global: false });
    expect(parseInlineDefinition('@b -> 3,5')).toEqual({ name: 'b', expr: '3,5', global: true });
  });

  it('turns a single-quoted whole expression into text', () => {
    expect(parseInlineDefinition("b -> 'test'")?.expr).toBe('"test"');
    expect(parseInlineDefinition('b -> "test"')?.expr).toBe('"test"');
  });

  it('does not treat a plain expression or a cell name as definition', () => {
    expect(parseInlineDefinition('a*2')).toBeNull();
    expect(parseInlineDefinition('A1 -> 3')).toBeNull();
  });

  it('collects all definitions of a text in order', () => {
    const defs = inlineDefinitionsInText('x ==a -> 3== und ==@b -> \'t\'== sowie ==a*2==');
    expect(defs.map((d) => [d.name, d.global])).toEqual([['a', false], ['b', true]]);
  });
});

describe('booleans and text values', () => {
  it('evaluates WAHR/FALSCH and TRUE/FALSE', () => {
    expect(show('WAHR')).toBe('WAHR');
    expect(show('FALSE')).toBe('FALSCH');
  });

  it('uses booleans as 1/0 in arithmetic and comparisons', () => {
    expect(show('WAHR+WAHR')).toBe('2');
    expect(show('1=1')).toBe('1');
  });

  it('shows text values unchanged', () => {
    expect(show('"test"')).toBe('test');
  });
});
