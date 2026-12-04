import { describe, expect, it } from 'vitest';
import { markdownToTipTap, tipTapToMarkdown } from '@/lib/bundleImportExport';

type Node = { type: string; content?: Node[]; text?: string; attrs?: Record<string, unknown> };

const types = (md: string) => markdownToTipTap(md).content.map((n) => n.type);
const plain = (n: Node): string => (n.text ?? '') + (n.content ?? []).map(plain).join('');

describe('markdownToTipTap keeps the layout of API writes', () => {
  it('keeps extra blank lines as empty paragraphs', () => {
    expect(types('a\n\nb')).toEqual(['paragraph', 'paragraph']);
    expect(types('a\n\n\nb')).toEqual(['paragraph', 'paragraph', 'paragraph']);
    const doc = markdownToTipTap('a\n\n\nb');
    expect((doc.content[1] as Node).content).toEqual([]);
  });

  it('does not add empty paragraphs for trailing blank lines', () => {
    expect(types('a\n\n\n')).toEqual(['paragraph']);
  });

  it('parses GFM tables into table nodes instead of raw text', () => {
    const doc = markdownToTipTap('| Name | Wert |\n|---|---|\n| Brot | 3 \\| 4 |\n| Milch |');
    expect(doc.content).toHaveLength(1);
    const table = doc.content[0] as Node;
    expect(table.type).toBe('table');
    const rows = table.content ?? [];
    expect(rows.map((r) => r.type)).toEqual(['tableRow', 'tableRow', 'tableRow']);
    expect((rows[0].content ?? []).map((c) => c.type)).toEqual(['tableHeader', 'tableHeader']);
    expect(plain(rows[0].content![0])).toBe('Name');
    expect(plain(rows[1].content![1])).toBe('3 | 4');
    expect(rows[2].content).toHaveLength(2); // short row is padded
  });

  it('round-trips tables, blank lines, headings and lists', () => {
    const md = [
      '# Titel',
      '',
      'Absatz',
      '',
      '',
      '## Liste',
      '',
      '- eins',
      '- zwei',
      '',
      '| A | B |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
      'Ende',
      '',
    ].join('\n');
    const once = tipTapToMarkdown(markdownToTipTap(md));
    const twice = tipTapToMarkdown(markdownToTipTap(once));
    expect(twice).toBe(once);
    expect(once).toContain('| A | B |\n| --- | --- |\n| 1 | 2 |');
    expect(once).toContain('- eins\n- zwei\n');
    expect(types(once)).toEqual(['heading', 'paragraph', 'paragraph', 'heading', 'bulletList', 'table', 'paragraph']);
  });

  it('exports an empty paragraph as one blank line that survives a second round', () => {
    const doc = { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'a' }] },
      { type: 'paragraph', content: [] },
      { type: 'paragraph', content: [{ type: 'text', text: 'b' }] },
    ] };
    const md = tipTapToMarkdown(doc);
    expect(types(md)).toEqual(['paragraph', 'paragraph', 'paragraph']);
  });
});
