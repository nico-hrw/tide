import { describe, it, expect, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Editor } from '@tiptap/core';
import { EditorContent } from '@tiptap/react';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { MathBlock, InlineMath } from '../MathBlock';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Array<{ editor: Editor; root: Root; el: HTMLElement }> = [];

afterEach(async () => {
    await act(async () => {
        mounted.splice(0).forEach(({ editor, root, el }) => {
            root.unmount();
            editor.destroy();
            el.remove();
        });
    });
});

async function makeEditor(content: Record<string, unknown>) {
    const el = document.body.appendChild(document.createElement('div'));
    let editor!: Editor;
    const root = createRoot(el);
    await act(async () => {
        editor = new Editor({
            extensions: [Document, Paragraph, Text, MathBlock, InlineMath],
            content: content as never,
        });
        root.render(<EditorContent editor={editor} />);
    });
    mounted.push({ editor, root, el });
    return { editor, el };
}

function inlineMathNodes(editor: Editor) {
    const out: string[] = [];
    editor.state.doc.descendants((node) => {
        if (node.type.name === 'inlineMath') {
            out.push(String(node.attrs.code ?? ''));
        }
    });
    return out;
}

function pressKey(editor: Editor, key: string) {
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

describe('InlineMath', () => {
    it('renders KaTeX and enters edit mode on click', async () => {
        const { el } = await makeEditor({
            type: 'doc',
            content: [
                {
                    type: 'paragraph',
                    content: [{ type: 'inlineMath', attrs: { code: '\\frac{1}{2}' } }],
                },
            ],
        });

        const viewSpan = el.querySelector('span.cursor-pointer');
        expect(viewSpan).not.toBeNull();
        expect(el.querySelector('.katex')).not.toBeNull();

        await act(async () => {
            viewSpan?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        });

        const input = el.querySelector<HTMLInputElement>('input[aria-label="Mathe-Formel bearbeiten"]');
        expect(input).not.toBeNull();
        expect(input?.value).toBe('\\frac{1}{2}');
    });

    it('enters edit mode on ArrowRight when cursor is immediately before inlineMath', async () => {
        const { editor, el } = await makeEditor({
            type: 'doc',
            content: [
                {
                    type: 'paragraph',
                    content: [
                        { type: 'text', text: 'A' },
                        { type: 'inlineMath', attrs: { code: 'x^2' } },
                        { type: 'text', text: 'B' },
                    ],
                },
            ],
        });

        // Position 2 is right after 'A' and before inlineMath
        editor.commands.setTextSelection(2);
        await act(async () => {
            pressKey(editor, 'ArrowRight');
        });

        const input = el.querySelector<HTMLInputElement>('input[aria-label="Mathe-Formel bearbeiten"]');
        expect(input).not.toBeNull();
        expect(input?.value).toBe('x^2');
        expect(input?.selectionStart).toBe(0);
    });

    it('enters edit mode on ArrowLeft when cursor is immediately after inlineMath', async () => {
        const { editor, el } = await makeEditor({
            type: 'doc',
            content: [
                {
                    type: 'paragraph',
                    content: [
                        { type: 'text', text: 'A' },
                        { type: 'inlineMath', attrs: { code: 'x^2' } },
                        { type: 'text', text: 'B' },
                    ],
                },
            ],
        });

        // Position 3 is right after inlineMath and before 'B'
        editor.commands.setTextSelection(3);
        await act(async () => {
            pressKey(editor, 'ArrowLeft');
        });

        const input = el.querySelector<HTMLInputElement>('input[aria-label="Mathe-Formel bearbeiten"]');
        expect(input).not.toBeNull();
        expect(input?.value).toBe('x^2');
        expect(input?.selectionStart).toBe(3);
    });

    it('creates an inlineMath node and opens edit mode when typing $', async () => {
        const { editor, el } = await makeEditor({
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Wert ' }] }],
        });

        editor.commands.setTextSelection(6);
        let handled = false;
        await act(async () => {
            editor.view.someProp('handleTextInput', (fn) => {
                if (fn(editor.view, 6, 6, '$', () => editor.state.tr)) {
                    handled = true;
                    return true;
                }
                return false;
            });
        });

        expect(handled).toBe(true);
        expect(inlineMathNodes(editor)).toEqual(['']);

        const input = el.querySelector<HTMLInputElement>('input[aria-label="Mathe-Formel bearbeiten"]');
        expect(input).not.toBeNull();
    });
});
