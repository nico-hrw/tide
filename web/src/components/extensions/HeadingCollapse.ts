import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';

// Collapsible headings. The collapsed state is a `collapsed` attribute on the heading node (it is part of the note,
// so it syncs). Hiding the content below a heading is a decoration, and the toggle is a widget at the end of the line.
// The plugin only shows the toggles and hides content while the note has the setting on (see Editor.tsx).
export const headingCollapseKey = new PluginKey<{ enabled: boolean; set: DecorationSet }>('headingCollapse');

function buildDecorations(doc: PMNode, enabled: boolean): DecorationSet {
    if (!enabled) return DecorationSet.empty;
    const decos: Decoration[] = [];
    const blocks: Array<{ node: PMNode; pos: number }> = [];
    doc.forEach((node, pos) => blocks.push({ node, pos }));

    blocks.forEach(({ node, pos }, i) => {
        if (node.type.name !== 'heading') return;
        const level = Number(node.attrs.level) || 1;
        const collapsed = node.attrs.collapsed === true;

        decos.push(Decoration.widget(pos + node.nodeSize - 1, (view, getPos) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'hc-toggle';
            button.contentEditable = 'false';
            button.textContent = collapsed ? '▸' : '▾';
            button.setAttribute('aria-label', collapsed ? 'Aufklappen' : 'Einklappen');
            button.setAttribute('aria-expanded', String(!collapsed));
            // Keep the caret where it is; the click only toggles.
            button.onmousedown = (e) => e.preventDefault();
            button.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                // getPos() points inside the heading (the widget sits in its text); the heading starts before its parent.
                const at = getPos();
                if (at === undefined) return;
                const inside = view.state.doc.resolve(at);
                if (inside.depth < 1 || inside.parent.type.name !== 'heading') return;
                const headingPos = inside.before(inside.depth);
                const heading = view.state.doc.nodeAt(headingPos);
                if (!heading) return;
                view.dispatch(
                    view.state.tr
                        .setNodeMarkup(headingPos, undefined, { ...heading.attrs, collapsed: !heading.attrs.collapsed })
                        .setMeta('addToHistory', false),
                );
            };
            return button;
        }, { side: 1, key: `hc-${pos}-${collapsed}`, ignoreSelection: true }));

        if (!collapsed) return;
        for (let j = i + 1; j < blocks.length; j++) {
            const next = blocks[j];
            if (next.node.type.name === 'heading' && (Number(next.node.attrs.level) || 1) <= level) break;
            decos.push(Decoration.node(next.pos, next.pos + next.node.nodeSize, { style: 'display: none' }));
        }
    });

    return DecorationSet.create(doc, decos);
}

export const HeadingCollapse = Extension.create({
    name: 'headingCollapse',
    addGlobalAttributes() {
        return [{
            types: ['heading'],
            attributes: {
                collapsed: {
                    default: false,
                    parseHTML: (el: HTMLElement) => el.getAttribute('data-collapsed') === 'true',
                    renderHTML: (attrs: Record<string, unknown>) => (attrs.collapsed ? { 'data-collapsed': 'true' } : {}),
                },
            },
        }];
    },
    addProseMirrorPlugins() {
        return [
            new Plugin({
                key: headingCollapseKey,
                state: {
                    init: () => ({ enabled: false, set: DecorationSet.empty }),
                    apply(tr, prev) {
                        const meta = tr.getMeta(headingCollapseKey);
                        const enabled = typeof meta === 'boolean' ? meta : prev.enabled;
                        if (typeof meta !== 'boolean' && !tr.docChanged) return prev;
                        if (!enabled) return enabled === prev.enabled ? prev : { enabled, set: DecorationSet.empty };
                        return { enabled, set: buildDecorations(tr.doc, enabled) };
                    },
                },
                props: {
                    decorations(state) {
                        return headingCollapseKey.getState(state)?.set ?? DecorationSet.empty;
                    },
                },
            }),
        ];
    },
});

export default HeadingCollapse;
