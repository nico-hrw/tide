import { createElement } from 'react';
import { Node, mergeAttributes } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import type { Node as PmNode } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { getDropdownRegistry } from '@/lib/dropdownRegistryInstance';
import { FALLBACK_COLOR, inkOn, isHexColor, type DropdownDef, type DropdownOption } from '@/lib/dropdownRegistry';
import { DropdownMenu } from './DropdownMenu';
import { DropdownOptionList } from './DropdownOptionList';
import { closePopup, openPopup } from './popupHost';

/** Only a 6-digit hex value reaches the DOM, anything else falls back. */
function safeColor(value: unknown): string {
    return isHexColor(value) ? value : FALLBACK_COLOR;
}

/** Shown text of a chip. Older documents kept it as a text child, newer ones in the `label` attribute. */
function chipText(node: PmNode): string {
    return (node.attrs.label as string) || node.textContent;
}

function paintChip(dom: HTMLElement, color: string): void {
    const c = safeColor(color);
    dom.style.background = c;
    dom.style.color = inkOn(c);
}

/**
 * Inline dropdown: an atom, so its text cannot be edited. Clicking the chip opens the option list; picking an option
 * changes the text and color. `dropdownId` and `optionId` point at the registry; `color` and `label` are snapshots so
 * the chip renders without a lookup.
 */
export const InlineDropdown = Node.create({
    name: 'inlineDropdown',
    group: 'inline',
    inline: true,
    atom: true,
    selectable: false,
    addKeyboardShortcuts() {
        return {
            ArrowRight: () => {
                const { selection, doc } = this.editor.state;
                if (selection instanceof NodeSelection && selection.node.type.name === this.name) {
                    this.editor.view.dispatch(
                        this.editor.state.tr.setSelection(TextSelection.create(doc, selection.to)),
                    );
                    return true;
                }
                if (selection instanceof TextSelection && selection.empty) {
                    const after = selection.$from.nodeAfter;
                    if (after?.type.name === this.name) {
                        this.editor.view.dispatch(
                            this.editor.state.tr.setSelection(
                                TextSelection.create(doc, selection.$from.pos + after.nodeSize),
                            ),
                        );
                        return true;
                    }
                }
                return false;
            },
            ArrowLeft: () => {
                const { selection, doc } = this.editor.state;
                if (selection instanceof NodeSelection && selection.node.type.name === this.name) {
                    this.editor.view.dispatch(
                        this.editor.state.tr.setSelection(TextSelection.create(doc, selection.from)),
                    );
                    return true;
                }
                if (selection instanceof TextSelection && selection.empty) {
                    const before = selection.$from.nodeBefore;
                    if (before?.type.name === this.name) {
                        this.editor.view.dispatch(
                            this.editor.state.tr.setSelection(
                                TextSelection.create(doc, selection.$from.pos - before.nodeSize),
                            ),
                        );
                        return true;
                    }
                }
                return false;
            },
            Backspace: () => {
                const { selection } = this.editor.state;
                if (selection instanceof TextSelection && selection.empty) {
                    const before = selection.$from.nodeBefore;
                    if (before?.type.name === this.name) {
                        const from = selection.$from.pos - before.nodeSize;
                        this.editor.view.dispatch(
                            this.editor.state.tr.delete(from, selection.$from.pos),
                        );
                        return true;
                    }
                }
                return false;
            },
        };
    },
    addAttributes() {
        return {
            dropdownId: { default: null, parseHTML: (el) => el.getAttribute('data-dropdown-id') },
            optionId: { default: null, parseHTML: (el) => el.getAttribute('data-option-id') },
            color: { default: FALLBACK_COLOR, parseHTML: (el) => safeColor(el.getAttribute('data-color')) },
            label: { default: '', parseHTML: (el) => el.getAttribute('data-label') ?? el.textContent ?? '' },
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
            'data-label': chipText(node),
        }), chipText(node)];
    },
    addNodeView() {
        return ({ node, getPos, editor }) => {
            let current = node;
            const dom = document.createElement('span');
            dom.setAttribute('data-type', 'inline-dropdown');
            dom.className = 'inline-dropdown';
            dom.contentEditable = 'false';
            dom.setAttribute('role', 'button');
            dom.style.cssText = 'border-radius:6px;padding:1px 6px 1px 8px;cursor:pointer;display:inline-flex;align-items:center;gap:4px;user-select:none;';
            paintChip(dom, node.attrs.color);
            const text = document.createElement('span');
            text.textContent = chipText(node);
            const arrow = document.createElement('span');
            arrow.style.cssText = 'font-size:11px;line-height:1;opacity:0.7;';
            arrow.textContent = '▾';
            dom.append(text, arrow);

            dom.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const pos = getPos();
                if (typeof pos !== 'number') return;
                openOptionList(editor, dom, pos, current.attrs.dropdownId as string | null, current.attrs.optionId as string | null);
            });

            return {
                dom,
                // Keep ProseMirror out of mouse events on the chip: the click handler above owns them.
                stopEvent: (event: Event) => event.type === 'mousedown' || event.type === 'click',
                ignoreMutation: () => true,
                update(updated: PmNode) {
                    if (updated.type.name !== 'inlineDropdown') return false;
                    current = updated;
                    paintChip(dom, updated.attrs.color);
                    text.textContent = chipText(updated);
                    return true;
                },
            };
        };
    },
});

const OPTIONS_ID = 'dropdown-options';

/** Opens the option list under the chip. Picking an option sets the chip text and color. */
function openOptionList(editor: Editor, anchor: HTMLElement, pos: number, dropdownId: string | null, optionId: string | null): void {
    const def = dropdownId ? getDropdownRegistry().get(dropdownId) : undefined;
    if (!def) return;
    const rect = anchor.getBoundingClientRect();
    openPopup(OPTIONS_ID, (close) => createElement(DropdownOptionList, {
        def,
        selectedOptionId: optionId,
        x: rect.left,
        y: rect.bottom + 4,
        onClose: close,
        onPick: (opt: DropdownOption) => {
            selectOption(editor, pos, def, opt);
            close();
        },
    }));
}

function selectOption(editor: Editor, pos: number, def: DropdownDef, opt: DropdownOption): void {
    const node: PmNode | null | undefined = editor.state.doc.nodeAt(pos);
    if (!node || node.type.name !== 'inlineDropdown') return;
    const tr = editor.state.tr;
    tr.setNodeMarkup(pos, undefined, { ...node.attrs, dropdownId: def.id, optionId: opt.id, color: safeColor(opt.color), label: opt.label });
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
    const label = empty ? first.label : editor.state.doc.textBetween(from, to, ' ');
    return editor
        .chain()
        .focus()
        .insertContentAt(
            empty ? from : { from, to },
            {
                type: 'inlineDropdown',
                attrs: { dropdownId: def.id, optionId: first.id, color: safeColor(first.color), label },
            },
        )
        .run();
}

const MENU_ID = 'dropdown-menu';

/**
 * Opens the right-click / "/" / bubble menu at a point. `startMode` skips the root menu and opens the dropdown list
 * directly. Used only in editable editors.
 */
export function openDropdownMenu(editor: Editor, x: number, y: number, startMode?: 'insert' | 'convert'): boolean {
    closePopup(OPTIONS_ID);
    openPopup(MENU_ID, (close) => createElement(DropdownMenu, {
        x,
        y,
        hasSelection: !editor.state.selection.empty,
        startMode,
        onApply: (def: DropdownDef) => { insertInlineDropdown(editor, def); },
        onClose: close,
    }));
    return true;
}
