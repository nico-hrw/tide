import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import Heading from '@tiptap/extension-heading';
import { HeadingCollapse, headingCollapseKey } from '../HeadingCollapse';

const editors: Editor[] = [];
afterEach(() => { editors.splice(0).forEach((e) => { const el = e.options.element as HTMLElement; e.destroy(); el.remove(); }); });

const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const h = (level: number, text: string, collapsed = false) => ({
  type: 'heading', attrs: { level, collapsed }, content: [{ type: 'text', text }],
});

function makeEditor(content: unknown[]) {
  const element = document.body.appendChild(document.createElement('div'));
  const editor = new Editor({
    element,
    extensions: [Document, Paragraph, Text, Heading.configure({ levels: [1, 2, 3] }), HeadingCollapse],
    content: { type: 'doc', content } as never,
  });
  editors.push(editor);
  editor.view.dispatch(editor.state.tr.setMeta(headingCollapseKey, true));
  return { editor, element };
}

/** Texts of the top-level blocks that are not hidden by the collapse decoration. */
function visibleTexts(element: HTMLElement): string[] {
  return Array.from(element.querySelectorAll('.ProseMirror > *'))
    .filter((el) => !(el as HTMLElement).style.display.includes('none'))
    .map((el) => Array.from(el.childNodes).filter((n) => !(n as HTMLElement).classList?.contains('hc-toggle')).map((n) => n.textContent).join(''));
}

describe('collapsible headings', () => {
  it('hides the content below a collapsed heading up to the next heading of the same or higher level', () => {
    const { element } = makeEditor([
      h(1, 'Eins', true), p('unter eins'), h(2, 'Unter', false), p('unter unter'), h(1, 'Zwei'), p('zwei'),
    ]);
    expect(visibleTexts(element)).toEqual(['Eins', 'Zwei', 'zwei']);
  });

  it('shows everything when the setting is off', () => {
    const { editor, element } = makeEditor([h(1, 'Eins', true), p('unter eins')]);
    editor.view.dispatch(editor.state.tr.setMeta(headingCollapseKey, false));
    expect(visibleTexts(element)).toEqual(['Eins', 'unter eins']);
  });

  it('toggles the collapsed attribute with the arrow', () => {
    const { editor, element } = makeEditor([h(1, 'Eins'), p('unter eins')]);
    const toggle = element.querySelector('.hc-toggle') as HTMLButtonElement;
    expect(toggle).not.toBeNull();
    toggle.click();
    expect(editor.state.doc.firstChild?.attrs.collapsed).toBe(true);
    expect(visibleTexts(element)).toEqual(['Eins']);
  });
});
