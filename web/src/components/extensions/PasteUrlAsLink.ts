import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';

/** A pasted web address (with or without protocol) without spaces. */
const URL_RE = /^(https?:\/\/|www\.)\S+$/i;

/**
 * Ctrl+V of a URL while text is selected turns the selection into a link
 * instead of replacing the text with the address.
 */
export const PasteUrlAsLink = Extension.create({
    name: 'pasteUrlAsLink',

    addProseMirrorPlugins() {
        const editor = this.editor;
        return [
            new Plugin({
                props: {
                    handlePaste(view, event) {
                        const { from, to, empty } = view.state.selection;
                        if (empty) return false;
                        const text = event.clipboardData?.getData('text/plain')?.trim();
                        if (!text || !URL_RE.test(text)) return false;
                        const href = /^https?:\/\//i.test(text) ? text : `https://${text}`;
                        editor.chain().focus().setTextSelection({ from, to }).setLink({ href }).run();
                        return true;
                    },
                },
            }),
        ];
    },
});

export default PasteUrlAsLink;
