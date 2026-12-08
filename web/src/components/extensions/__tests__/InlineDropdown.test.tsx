import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { act } from 'react';
import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { DropdownRegistry, type DropdownDef, type DropdownStorage } from '@/lib/dropdownRegistry';
import { InlineDropdown, insertInlineDropdown, openDropdownMenu } from '../InlineDropdown';

const h = vi.hoisted(() => ({ reg: null as unknown as DropdownRegistry }));
vi.mock('@/lib/dropdownRegistryInstance', () => ({ getDropdownRegistry: () => h.reg }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const status: DropdownDef = {
  id: 'd1',
  name: 'Status',
  options: [
    { id: 'o1', label: 'Offen', color: '#EAF3DE' },
    { id: 'o2', label: 'Erledigt', color: '#FCEBEB' },
  ],
};

function storageWith(defs: DropdownDef[]): DropdownStorage {
  return { load: async () => structuredClone(defs), save: async () => undefined };
}

const editors: Editor[] = [];
afterEach(() => {
  document.querySelectorAll('#dropdown-menu-host').forEach((el) => el.remove());
  editors.splice(0).forEach((e) => { const el = e.options.element as HTMLElement; e.destroy(); el.remove(); });
});

function makeEditor(text: string) {
  const element = document.body.appendChild(document.createElement('div'));
  const editor = new Editor({
    element,
    extensions: [Document, Paragraph, Text, InlineDropdown],
    content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } as never,
  });
  editors.push(editor);
  return editor;
}

/** The chip nodes of the document, as plain objects. */
const chips = (editor: Editor) => {
  const out: { text: string; color: string; dropdownId: string | null; optionId: string | null }[] = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'inlineDropdown') {
      out.push({ text: node.attrs.label, color: node.attrs.color, dropdownId: node.attrs.dropdownId, optionId: node.attrs.optionId });
    }
  });
  return out;
};

const buttonWith = (label: string) =>
  Array.from(document.querySelectorAll<HTMLButtonElement>('[role=menu] button')).find((b) => b.textContent?.includes(label));

beforeAll(async () => {
  h.reg = new DropdownRegistry(storageWith([status]));
  await h.reg.ensureLoaded();
});

describe('insertInlineDropdown', () => {
  it('inserts a chip at the cursor with the color of the first option', () => {
    const editor = makeEditor('Text');
    editor.commands.setTextSelection(1);
    insertInlineDropdown(editor, status);
    expect(chips(editor)).toEqual([{ text: 'Offen', color: '#EAF3DE', dropdownId: 'd1', optionId: 'o1' }]);
  });

  it('converts the selected text into the chip and keeps it as text', () => {
    const editor = makeEditor('Hallo Welt');
    editor.commands.setTextSelection({ from: 1, to: 6 });
    insertInlineDropdown(editor, status);
    expect(chips(editor)).toEqual([{ text: 'Hallo', color: '#EAF3DE', dropdownId: 'd1', optionId: 'o1' }]);
  });
});

describe('right-click menu', () => {
  it('inserts a dropdown via Einfügen > Dropdown', async () => {
    const editor = makeEditor('Text');
    editor.commands.setTextSelection(1);
    await act(async () => { openDropdownMenu(editor, 10, 10); });
    await act(async () => { buttonWith('Einfügen')?.click(); });
    await act(async () => { buttonWith('Status')?.click(); });
    expect(chips(editor)).toHaveLength(1);
    expect(chips(editor)[0].dropdownId).toBe('d1');
  });

  it('converts a selection via Auswahl umwandeln > Dropdown', async () => {
    const editor = makeEditor('Hallo Welt');
    editor.commands.setTextSelection({ from: 1, to: 6 });
    await act(async () => { openDropdownMenu(editor, 10, 10); });
    await act(async () => { buttonWith('Auswahl umwandeln')?.click(); });
    await act(async () => { buttonWith('Status')?.click(); });
    expect(chips(editor)).toEqual([{ text: 'Hallo', color: '#EAF3DE', dropdownId: 'd1', optionId: 'o1' }]);
  });

  it('offers "Neues Dropdown…" even when no dropdown exists yet', async () => {
    h.reg = new DropdownRegistry(storageWith([]));
    await h.reg.ensureLoaded();
    const editor = makeEditor('Text');
    editor.commands.setTextSelection(1);
    await act(async () => { openDropdownMenu(editor, 10, 10); });
    await act(async () => { buttonWith('Einfügen')?.click(); });
    expect(buttonWith('Neues Dropdown')).toBeDefined();
    expect(document.querySelector('[role=menu]')?.textContent).toContain('Noch keine Dropdowns');
  });
});

function pressKey(editor: Editor, key: string) {
  editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

describe('InlineDropdown arrow navigation', () => {
  it('moves cursor past the chip on ArrowRight as an empty TextSelection', () => {
    const editor = makeEditor('AB');
    editor.commands.setTextSelection(2); // between A and B
    insertInlineDropdown(editor, status);
    // Chip is at pos 2..3 (nodeSize 1)
    editor.commands.setTextSelection(2);
    pressKey(editor, 'ArrowRight');

    const { selection } = editor.state;
    expect(selection).toBeInstanceOf(TextSelection);
    expect(selection).not.toBeInstanceOf(NodeSelection);
    expect(selection.empty).toBe(true);
    expect(selection.from).toBe(3);
  });

  it('moves cursor before the chip on ArrowLeft as an empty TextSelection', () => {
    const editor = makeEditor('AB');
    editor.commands.setTextSelection(2);
    insertInlineDropdown(editor, status);
    editor.commands.setTextSelection(3);
    pressKey(editor, 'ArrowLeft');

    const { selection } = editor.state;
    expect(selection).toBeInstanceOf(TextSelection);
    expect(selection).not.toBeInstanceOf(NodeSelection);
    expect(selection.empty).toBe(true);
    expect(selection.from).toBe(2);
  });

  it('skips consecutive inlineDropdown nodes one-by-one', () => {
    const editor = makeEditor('AB');
    editor.commands.setTextSelection(2);
    insertInlineDropdown(editor, status);
    insertInlineDropdown(editor, status);
    // Chips at 2..3 and 3..4
    editor.commands.setTextSelection(2);
    pressKey(editor, 'ArrowRight');
    expect(editor.state.selection.from).toBe(3);
    pressKey(editor, 'ArrowRight');
    expect(editor.state.selection.from).toBe(4);
    pressKey(editor, 'ArrowLeft');
    expect(editor.state.selection.from).toBe(3);
    pressKey(editor, 'ArrowLeft');
    expect(editor.state.selection.from).toBe(2);
  });

  it('still deletes the chip on Backspace when cursor is right after it', () => {
    const editor = makeEditor('AB');
    editor.commands.setTextSelection(2);
    insertInlineDropdown(editor, status);
    expect(chips(editor)).toHaveLength(1);
    editor.commands.setTextSelection(3);
    pressKey(editor, 'Backspace');
    expect(chips(editor)).toHaveLength(0);
  });
});
