import { Node, mergeAttributes } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import type { Node as PmNode } from '@tiptap/pm/model';
import { getDropdownRegistry } from '@/lib/dropdownRegistryInstance';
import type { DropdownDef } from '@/lib/dropdownRegistry';

const FALLBACK_COLOR = '#E6F1FB';
const HEX = /^#[0-9a-fA-F]{6}$/;

/** Same rule as the registry: only a 6-digit hex value reaches the DOM, anything else falls back. */
function safeColor(value: unknown): string {
    return typeof value === 'string' && HEX.test(value) ? value : FALLBACK_COLOR;
}

/**
 * Inline dropdown: plain text with a colored background and an arrow. The text is the currently chosen option.
 * `dropdownId` points at the central registry; `color` is a snapshot so the chip renders without a lookup.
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
            const dom = document.createElement('span');
            dom.setAttribute('data-type', 'inline-dropdown');
            dom.className = 'inline-dropdown';
            dom.style.cssText = 'border-radius:6px;padding:1px 4px 1px 8px;cursor:default;display:inline-flex;align-items:center;gap:4px;';
            dom.style.background = safeColor(node.attrs.color);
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
                openOptionList(editor, arrow, pos, node.attrs.dropdownId as string | null);
            });
            dom.appendChild(arrow);
            return { dom, contentDOM: content };
        };
    },
});

const POPUP_ID = 'inline-dropdown-popup';

/** Lists the options of the dropdown; picking one writes the option label as the chip text. */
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
        item.textContent = opt.label;
        item.style.cssText = 'padding:6px 8px;border-radius:6px;cursor:pointer;color:var(--text-primary);';
        item.addEventListener('mousedown', (e) => e.preventDefault());
        item.addEventListener('click', () => {
            selectOption(editor, pos, def, opt.id, opt.label);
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

let detachOutside: (() => void) | null = null;

function closeOptionList(): void {
    detachOutside?.();
    detachOutside = null;
    document.getElementById(POPUP_ID)?.remove();
}

function selectOption(editor: Editor, pos: number, def: DropdownDef, optionId: string, label: string): void {
    const node: PmNode | null | undefined = editor.state.doc.nodeAt(pos);
    if (!node || node.type.name !== 'inlineDropdown') return;
    const tr = editor.state.tr;
    tr.replaceWith(pos + 1, pos + 1 + node.content.size, editor.schema.text(label));
    tr.setNodeMarkup(pos, undefined, { ...node.attrs, dropdownId: def.id, optionId, color: def.color });
    editor.view.dispatch(tr);
}

const MENU_ID = 'inline-dropdown-menu';

/**
 * Right-click menu entry point. Lists the user's dropdowns: with a selection the text becomes a dropdown ("Umwandeln"),
 * without one a chip with the first option is inserted at the cursor ("Einfügen").
 */
export function openDropdownMenu(editor: Editor, x: number, y: number): boolean {
    const defs = getDropdownRegistry().definitions();
    if (defs.length === 0) return false;
    closeOptionList();
    document.getElementById(MENU_ID)?.remove();
    const hasSelection = !editor.state.selection.empty;
    const menu = document.createElement('div');
    menu.id = MENU_ID;
    menu.setAttribute('role', 'menu');
    menu.style.cssText = `position:fixed;top:${y}px;left:${x}px;z-index:1000;min-width:180px;background:var(--surface-popover);border:0.5px solid var(--border);border-radius:8px;box-shadow:var(--shadow-popover);padding:4px;font-size:13px;`;
    const heading = document.createElement('div');
    heading.textContent = hasSelection ? 'Auswahl umwandeln in' : 'Dropdown einfügen';
    heading.style.cssText = 'padding:6px 8px;color:var(--text-secondary);';
    menu.appendChild(heading);
    defs.forEach((def) => {
        const item = document.createElement('div');
        item.setAttribute('role', 'menuitem');
        item.textContent = def.name;
        item.style.cssText = 'padding:6px 8px;border-radius:6px;cursor:pointer;color:var(--text-primary);';
        item.addEventListener('mousedown', (e) => e.preventDefault());
        item.addEventListener('click', () => {
            insertInlineDropdown(editor, def.id);
            menu.remove();
        });
        menu.appendChild(item);
    });
    document.body.appendChild(menu);
    const onDown = (e: MouseEvent) => {
        if (!menu.contains(e.target as globalThis.Node)) {
            menu.remove();
            document.removeEventListener('mousedown', onDown);
        }
    };
    setTimeout(() => document.addEventListener('mousedown', onDown), 0);
    return true;
}

/**
 * Wraps the current selection (or inserts a chip with the first option) as a dropdown. Serves both "Einfügen" and
 * "Umwandeln", since the selected text becomes the chip text.
 */
export function insertInlineDropdown(editor: Editor, dropdownId: string): boolean {
    const def = getDropdownRegistry().get(dropdownId);
    const first = def?.options[0];
    if (!def || !first) return false;
    const { from, to, empty } = editor.state.selection;
    const text = empty ? first.label : editor.state.doc.textBetween(from, to, ' ');
    return editor
        .chain()
        .focus()
        .insertContentAt(
            empty ? from : { from, to },
            {
                type: 'inlineDropdown',
                attrs: { dropdownId: def.id, optionId: first.id, color: def.color },
                content: [{ type: 'text', text }],
            },
        )
        .run();
}
