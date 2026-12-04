import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';

// Heading numbers (1, 1.1, 1.1.1) as decorations: they are drawn in the editor, never stored in the note.
// The plugin is switched with a transaction meta (see Editor.tsx), so it does not touch the document or undo.
export const headingNumbersKey = new PluginKey<{ enabled: boolean; set: DecorationSet }>('headingNumbers');

function buildDecorations(doc: PMNode, enabled: boolean): DecorationSet {
    if (!enabled) return DecorationSet.empty;
    const decos: Decoration[] = [];
    let a = 0, b = 0, c = 0;
    doc.descendants((node, pos) => {
        if (node.type.name !== 'heading') return true;
        const level = Number(node.attrs.level) || 1;
        let label: string;
        if (level <= 1) { a++; b = 0; c = 0; label = `${a}`; }
        else if (level === 2) { b++; c = 0; label = `${a}.${b}`; }
        else { c++; label = `${a}.${b}.${c}`; }
        decos.push(Decoration.widget(pos + 1, () => {
            const span = document.createElement('span');
            span.className = 'hn-num';
            span.contentEditable = 'false';
            span.textContent = label;
            return span;
        }, { side: -1, key: `hn-${pos}-${label}`, ignoreSelection: true }));
        return false;
    });
    return DecorationSet.create(doc, decos);
}

export const HeadingNumbers = Extension.create({
    name: 'headingNumbers',
    addProseMirrorPlugins() {
        return [
            new Plugin({
                key: headingNumbersKey,
                state: {
                    init: () => ({ enabled: false, set: DecorationSet.empty }),
                    apply(tr, prev) {
                        const meta = tr.getMeta(headingNumbersKey);
                        const enabled = typeof meta === 'boolean' ? meta : prev.enabled;
                        if (typeof meta !== 'boolean' && !tr.docChanged) return prev;
                        if (!enabled) return enabled === prev.enabled ? prev : { enabled, set: DecorationSet.empty };
                        return { enabled, set: buildDecorations(tr.doc, enabled) };
                    },
                },
                props: {
                    decorations(state) {
                        return headingNumbersKey.getState(state)?.set ?? DecorationSet.empty;
                    },
                },
            }),
        ];
    },
});

export default HeadingNumbers;
