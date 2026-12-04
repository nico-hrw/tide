import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { InlineFormulas } from '../InlineFormulas';
import { scopeForDoc } from '../variablesScope';
import type { Definition } from '@/lib/formula/scope';

const editors: Editor[] = [];
afterEach(() => { editors.splice(0).forEach((e) => { const el = e.options.element as HTMLElement; e.destroy(); el.remove(); }); });

function makeEditor(text: string, onGlobalsChange?: (defs: Definition[], hadGlobals: boolean) => void) {
  const element = document.body.appendChild(document.createElement('div'));
  const editor = new Editor({
    element,
    extensions: [
      Document, Paragraph, Text,
      InlineFormulas.configure({ getScope: (doc) => scopeForDoc(doc, () => []), onGlobalsChange }),
    ],
    content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: `${text} .` }] }] } as never,
  });
  editors.push(editor);
  // The cursor must sit outside every span, otherwise the raw "==...==" stays visible (by design).
  editor.commands.setTextSelection(editor.state.doc.content.size - 1);
  return { editor, element };
}

/** Text of the result widgets the inline plugin rendered (the spans carry the raw expression as title). */
const shownValues = (element: HTMLElement) =>
  Array.from(element.querySelectorAll('span[title^="=="]')).map((s) => s.textContent);

describe('inline definitions in the editor', () => {
  it('shows only the value of a definition and resolves it in later spans', () => {
    const { element } = makeEditor("A ==a -> 3== B ==@b -> 'test'== C ==a*2==");
    expect(shownValues(element)).toEqual(['3', 'test', '6']);
  });

  it('accepts double and single quotes for text values', () => {
    const { element } = makeEditor('==c -> "hallo"== ==d -> \'welt\'==');
    expect(shownValues(element)).toEqual(['hallo', 'welt']);
  });

  it('shows booleans as WAHR/FALSCH', () => {
    const { element } = makeEditor('==t -> WAHR== ==f -> FALSCH==');
    expect(shownValues(element)).toEqual(['WAHR', 'FALSCH']);
  });

  it('reports globals (with @) when they change, and not for local definitions', () => {
    const calls: Array<{ names: string[]; hadGlobals: boolean }> = [];
    const { editor } = makeEditor('==a -> 1==', (defs, hadGlobals) => {
      calls.push({ names: defs.filter((d) => d.global).map((d) => d.name), hadGlobals });
    });
    editor.view.dispatch(editor.state.tr.insertText(' ==@g -> 2==', editor.state.doc.content.size - 1));
    expect(calls).toEqual([{ names: ['g'], hadGlobals: false }]);
  });
});
