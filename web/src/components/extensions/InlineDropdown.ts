import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Node, mergeAttributes } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import type { Node as PmNode } from '@tiptap/pm/model';
import { getDropdownRegistry } from '@/lib/dropdownRegistryInstance';
import { FALLBACK_COLOR, isHexColor, type DropdownDef, type DropdownOption } from '@/lib/dropdownRegistry';
import { DropdownMenu } from './DropdownMenu';

/** Only a 6-digit hex value reaches the DOM, anything else falls back. */
function safeColor(value: unknown): string {
    return isHexColor(value) ? value : FALLBACK_COLOR;
}

function applyChipStyle(dom: HTMLElement, color: string): void {
    dom.style.background = safeColor(color);
}

/**
 * Inline dropdown: plain text with the color of the selected option and an arrow. `dropdownId` and `optionId` point
 * at the registry; `color` is a snapshot of the option color so the chip renders without a lookup.
 */
export const InlineDropdown = Node.create({
    name: 'inlineDropdown',
    group: 'inline',
    inline: true,
    content: 'text*',
    addAttributes() {
        return {
            dropdownId: { default: null, parseHTML: (el) => el.getAttribute('data-dropdown-id') },
            optionId: { default: null, parseHTML: (el) => el.getAttribute('data-option-id') },
            color: { default: FALLBACK_COLOR, parseHTML: (el) => safeColor(el.getAttribute('data-color')) },
        };
    },
    parseHTML() {
        return [{ tag: 'span[data-type="inline-dropdown"]' }];
    },
    renderHTML({ node, HTMLAttributes }) {
        return ['span', mergeAttributes(HTMLAttributes, {
            'data-type': 'inline-dropdown',
            'data-dropdown-id': node.attrs.dropdownId ?? '',
            'data-option-id': node.attrs.optionId ?? '',
            'data-color': node.attrs.color ?? '',
        }), 0];
    },
    addNodeView() {
        return ({ node, getPos, editor }) => {
            let current = node;
            const dom = document.createElement('span');
            dom.setAttribute('data-type', 'inline-dropdown');
            dom.className = 'inline-dropdown';
            dom.style.cssText = 'border-radius:6px;padding:1px 4px 1px 8px;cursor:default;display:inline-flex;align-items:center;gap:4px;';
            applyChipStyle(dom, node.attrs.color);
            const content = document.createElement('span');
            dom.appendChild(content);
            const arrow = document.createElement('span');
            arrow.contentEditable = 'false';
            arrow.setAttribute('role', 'button');
            arrow.setAttribute('aria-label', 'Option wählen');
            arrow.style.cssText = 'cursor:pointer;font-size:11px;line-height:1;opacity:0.7;user-select:none;';
            arrow.textContent = '▾';
            arrow.addEventListener('mousedown', (e) => e.preventDefault());
            arrow.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const pos = getPos();
                if (typeof pos !== 'number') return;
                openOptionList(editor, arrow, pos, current.attrs.dropdownId as string | null);
            });
            dom.appendChild(arrow);
            return {
                dom,
                contentDOM: content,
                update(updated: PmNode) {
                    if (updated.type.name !== 'inlineDropdown') return false;
                    current = updated;
                    applyChipStyle(dom, updated.attrs.color);
                    return true;
                },
            };
        };
    },
});

const POPUP_ID = 'inline-dropdown-popup';
let detachOutside: (() => void) | null = null;

/** Lists the options of the dropdown with their colors; picking one sets the chip text and color. */
function openOptionList(editor: Editor, anchor: HTMLElement, pos: number, dropdownId: string | null): void {
    closeOptionList();
    const def = dropdownId ? getDropdownRegistry().get(dropdownId) : undefined;
    if (!def) return;
    const rect = anchor.getBoundingClientRect();
    const list = document.createElement('div');
    list.id = POPUP_ID;
    list.setAttribute('role', 'listbox');
    list.style.cssText = `position:fixed;top:${rect.bottom + 4}px;left:${rect.left}px;z-index:1000;min-width:160px;background:var(--surface-popover);border:0.5px solid var(--border);border-radius:8px;box-shadow:var(--shadow-popover);padding:4px;font-size:13px;`;
    def.options.forEach((opt) => {
        const item = document.createElement('div');
        item.setAttribute('role', 'option');
        item.style.cssText = 'padding:6px 8px;border-radius:6px;cursor:pointer;color:var(--text-primary);display:flex;align-items:center;gap:8px;';
        const swatch = document.createElement('span');
        swatch.style.cssText = `width:10px;height:10px;border-radius:50%;background:${safeColor(opt.color)};flex:none;`;
        item.appendChild(swatch);
        item.appendChild(document.createTextNode(opt.label));
        item.addEventListener('mousedown', (e) => e.preventDefault());
        item.addEventListener('click', () => {
            selectOption(editor, pos, def, opt);
            closeOptionList();
        });
        list.appendChild(item);
    });
    document.body.appendChild(list);
    const onDown = (e: MouseEvent) => {
        if (!list.contains(e.target as globalThis.Node)) closeOptionList();
    };
    detachOutside = () => document.removeEventListener('mousedown', onDown);
    setTimeout(() => document.addEventListener('mousedown', onDown), 0);
}

function closeOptionList(): void {
    detachOutside?.();
    detachOutside = null;
    document.getElementById(POPUP_ID)?.remove();
}

function selectOption(editor: Editor, pos: number, def: DropdownDef, opt: DropdownOption): void {
    const node: PmNode | null | undefined = editor.state.doc.nodeAt(pos);
    if (!node || node.type.name !== 'inlineDropdown') return;
    const tr = editor.state.tr;
    tr.replaceWith(pos + 1, pos + 1 + node.content.size, editor.schema.text(opt.label));
    tr.setNodeMarkup(pos, undefined, { ...node.attrs, dropdownId: def.id, optionId: opt.id, color: safeColor(opt.color) });
    editor.view.dispatch(tr);
}

/**
 * Inserts the dropdown into the editor. With a selection the selected text becomes the chip text ("Umwandeln"),
 * without one the chip shows the first option at the cursor ("Einfügen").
 */
export function insertInlineDropdown(editor: Editor, def: DropdownDef): boolean {
    const first = def.options[0];
    if (!first) return false;
    const { from, to, empty } = editor.state.selection;
    const text = empty ? first.label : editor.state.doc.textBetween(from, to, ' ');
    return editor
        .chain()
        .focus()
        .insertContentAt(
            empty ? from : { from, to },
            {
                type: 'inlineDropdown',
                attrs: { dropdownId: def.id, optionId: first.id, color: safeColor(first.color) },
                content: [{ type: 'text', text }],
            },
        )
        .run();
}

const HOST_ID = 'dropdown-menu-host';
let closeMenu: (() => void) | null = null;

/**
 * Opens the right-click menu at the pointer. Used only in editable editors, where it replaces the browser menu: the
 * menu offers "Einfügen" and "Umwandeln" for dropdowns and must stay reachable even without any dropdown yet.
 */
export function openDropdownMenu(editor: Editor, x: number, y: number, startMode?: 'insert' | 'convert'): boolean {
    closeMenu?.();
    const host = document.createElement('div');
    host.id = HOST_ID;
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    const close = () => {
        document.removeEventListener('mousedown', onDown, true);
        if (closeMenu === close) closeMenu = null;
        setTimeout(() => { root.unmount(); host.remove(); }, 0);
    };
    const onDown = (e: MouseEvent) => {
        if (!host.contains(e.target as globalThis.Node)) close();
    };
    closeMenu = close;
    root.render(createElement(DropdownMenu, {
        x,
        y,
        hasSelection: !editor.state.selection.empty,
        startMode,
        onApply: (def: DropdownDef) => { insertInlineDropdown(editor, def); },
        onClose: close,
    }));
    setTimeout(() => document.addEventListener('mousedown', onDown, true), 0);
    return true;
}
