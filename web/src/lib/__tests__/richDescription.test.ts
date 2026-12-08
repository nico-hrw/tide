import { describe, it, expect } from 'vitest';
import { parseRichDoc, richDocToPlainText, isRichDocEmpty, type RichDoc } from '../richDescription';

const para = (...parts: string[]) => ({ type: 'paragraph', content: parts.map((text) => ({ type: 'text', text })) });

describe('parseRichDoc', () => {
  it('accepts a doc object', () => {
    const doc = { type: 'doc', content: [para('Hallo')] };
    expect(parseRichDoc(doc)).toEqual(doc);
  });

  it('rejects legacy plain text and other shapes', () => {
    expect(parseRichDoc('nur text')).toBeNull();
    expect(parseRichDoc(null)).toBeNull();
    expect(parseRichDoc({ type: 'paragraph' })).toBeNull();
    expect(parseRichDoc({ type: 'doc', content: 'kaputt' })).toBeNull();
  });
});

describe('richDocToPlainText', () => {
  it('turns paragraphs into lines', () => {
    const doc = { type: 'doc', content: [para('Erste Zeile'), para('Zweite')] } as RichDoc;
    expect(richDocToPlainText(doc)).toBe('Erste Zeile\nZweite');
  });

  it('keeps the text of inline dropdowns', () => {
    const chip = { type: 'inlineDropdown', attrs: { dropdownId: 'd1' }, content: [{ type: 'text', text: 'In Arbeit' }] };
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Status: ' }, chip]}] } as RichDoc;
    expect(richDocToPlainText(doc)).toBe('Status: In Arbeit');
  });

  it('uses the label of an atomic dropdown chip', () => {
    const chip = { type: 'inlineDropdown', attrs: { dropdownId: 'd1', optionId: 'o1', color: '#EAF3DE', label: 'Erledigt' } };
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Stand: ' }, chip]}] } as RichDoc;
    expect(richDocToPlainText(doc)).toBe('Stand: Erledigt');
  });

  it('returns an empty string for missing or empty documents', () => {
    expect(richDocToPlainText(null)).toBe('');
    expect(richDocToPlainText({ type: 'doc' })).toBe('');
  });

  it('drops trailing empty lines', () => {
    const doc = { type: 'doc', content: [para('Text'), { type: 'paragraph' }] } as RichDoc;
    expect(richDocToPlainText(doc)).toBe('Text');
  });
});

describe('isRichDocEmpty', () => {
  it('treats a document without text as empty', () => {
    expect(isRichDocEmpty({ type: 'doc', content: [{ type: 'paragraph' }] })).toBe(true);
    expect(isRichDocEmpty({ type: 'doc', content: [para('x')] })).toBe(false);
  });
});

import { storedTextToDoc, mentionToken } from '../richDescription';

describe('storedTextToDoc', () => {
  it('round-trips text with mention tokens exactly', () => {
    const stored = `Hallo ${mentionToken('u1', 'Anna')} bitte prüfen\n\nDanach ${mentionToken('u2', 'Ben')}`;
    expect(richDocToPlainText(storedTextToDoc(stored))).toBe(stored);
  });

  it('turns tokens into mention nodes', () => {
    const doc = storedTextToDoc(`Mit ${mentionToken('u1', 'Anna')}`);
    const para = doc.content?.[0];
    expect(para?.content?.[1]).toEqual({ type: 'eventMention', attrs: { id: 'u1', label: 'Anna' } });
  });

  it('keeps legacy plain text unchanged', () => {
    expect(richDocToPlainText(storedTextToDoc('nur Text'))).toBe('nur Text');
  });
});
