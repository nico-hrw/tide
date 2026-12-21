import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { docToPlainText, isProtectedFile } from '../notePreview';

describe('docToPlainText', () => {
  it('reads paragraphs, headings, lists and mention labels', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Titel' }] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Punkt' }, { type: 'mention', attrs: { id: 'x', label: 'Andere Notiz' } }] }] }] },
      ],
    };
    expect(docToPlainText(JSON.stringify(doc))).toBe('Titel\nPunkt Andere Notiz'.replace(' Andere', 'Andere'));
  });

  it('strips markdown syntax from raw text notes', () => {
    expect(docToPlainText('# Überschrift\n- **fett** und [Link](http://x)')).toBe('Überschrift\nfett und Link');
  });

  it('falls back to the Yjs state when the JSON body is empty', () => {
    const ydoc = new Y.Doc();
    const frag = ydoc.getXmlFragment('prosemirror');
    const p = new Y.XmlElement('paragraph');
    p.insert(0, [new Y.XmlText('Aus Yjs')]);
    frag.insert(0, [p]);
    const update = Buffer.from(Y.encodeStateAsUpdate(ydoc)).toString('base64');
    expect(docToPlainText(JSON.stringify({ type: 'doc', content: [], __yjs: update }))).toBe('Aus Yjs');
  });
});

describe('isProtectedFile', () => {
  it('returns false for a normal V2 note that has isLocked=true fallback flag without PIN/password', () => {
    expect(isProtectedFile({ id: 'n1', title: 'Normale Notiz', isLocked: true, version: 2 }, [])).toBe(false);
  });

  it('returns true for directly PIN- or password-protected notes', () => {
    expect(isProtectedFile({ id: 'n1', title: 'A', has_pin: true }, [])).toBe(true);
    expect(isProtectedFile({ id: 'n2', title: 'B', is_locked: true }, [])).toBe(true);
    expect(isProtectedFile({ id: 'n3', title: 'C', metadata: { has_custom_password: true } }, [])).toBe(true);
    expect(isProtectedFile({ id: 'n4', title: 'D', metadata: { security_settings: { has_custom_password: true } } }, [])).toBe(true);
    expect(isProtectedFile({ id: 'n5', title: '#Geheim' }, [])).toBe(true);
  });

  it('returns true for a normal note inside a protected parent or grandparent folder', () => {
    const files = [
      { id: 'f-root', type: 'folder', title: 'Tresor', has_pin: true, parent_id: null },
      { id: 'f-sub', type: 'folder', title: 'Unterordner', parent_id: 'f-root' },
      { id: 'n-direct', type: 'note', title: 'Notiz 1', parent_id: 'f-root' },
      { id: 'n-nested', type: 'note', title: 'Notiz 2', parent_id: 'f-sub' },
    ];
    expect(isProtectedFile(files[2], files)).toBe(true);
    expect(isProtectedFile(files[3], files)).toBe(true);
  });

  it('returns false for a normal note inside a normal unprotected folder', () => {
    const files = [
      { id: 'f-normal', type: 'folder', title: 'Uni', parent_id: null },
      { id: 'n-normal', type: 'note', title: 'Vorlesung', isLocked: true, parent_id: 'f-normal' },
    ];
    expect(isProtectedFile(files[1], files)).toBe(false);
  });

  it('handles cyclic parent_id references without infinite loop', () => {
    const files = [
      { id: 'f1', type: 'folder', title: 'A', parent_id: 'f2' },
      { id: 'f2', type: 'folder', title: 'B', parent_id: 'f1' },
      { id: 'n1', type: 'note', title: 'Note', parent_id: 'f1' },
    ];
    expect(isProtectedFile(files[2], files)).toBe(false);
  });
});
