"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import { X } from 'lucide-react';
import { InlineDropdown, openDropdownMenu } from '../extensions/InlineDropdown';
import { EventMentionNode } from '../extensions/EventMentionNode';
import { MentionShareToast } from './MentionShareToast';
import { useT } from '@/components/Settings/useT';
import { useDataStore } from '@/store/useDataStore';
import { EMPTY_RICH_DOC, richDocToPlainText, storedTextToDoc, type RichDoc } from '@/lib/richDescription';
import { mentionRows, mentionTrigger, parseEventMentions, removedMentions, type EventMention } from '@/lib/eventMentions';
import {
    canMentionInEvent, precheckEventMention, recordSessionPick, shareEventViaMention, undoEventMentionShare, type MentionSession,
} from '@/lib/eventMentionShare';
import { handleRemovedContactMentions } from '@/lib/mentionShare';
import { ensureContactsLoaded, resetContactsRequest, type ContactMentionItem } from '@/components/extensions/mentionGroups';

/** Contact sharing for an event. Omit for fields without @-mentions (e.g. todos). */
export interface RichMentionOptions {
    /** Event (or occurrence) id. Empty for a draft: no menu then, nothing to share yet. */
    eventId: string;
    isPrivate?: boolean;
    /** Sheets that save on confirm pass their session; blur then asks no revoke question. */
    session?: MentionSession;
    toastZIndex?: number;
}

interface RichDescriptionFieldProps {
    /** Stored rich document; use `key` on the parent to reset the field when the item changes. */
    initial: RichDoc | null;
    /** Stored description without rich document (legacy text, possibly with mention tokens). */
    fallbackText: string;
    placeholder: string;
    ariaLabel: string;
    /** Called on blur when the content changed. `plain` is the mirror stored in `description`. */
    onCommit: (doc: RichDoc, plain: string) => void;
    /** Called on every change, for hosts that save on confirm and read the value from their own state. */
    onChange?: (doc: RichDoc, plain: string) => void;
    editable?: boolean;
    mentions?: RichMentionOptions;
}

interface MenuState { from: number; to: number; query: string; active: number }

/** Mentioned people in the document, one entry per person. */
function mentionsIn(doc: Editor['state']['doc']): EventMention[] {
    const out: EventMention[] = [];
    doc.descendants((node) => {
        if (node.type.name === 'eventMention' && !out.some((m) => m.id === node.attrs.id)) {
            out.push({ id: String(node.attrs.id), label: String(node.attrs.label) });
        }
        return true;
    });
    return out;
}

/**
 * Text before the caret in the current paragraph, with the document position of every character. Inline dropdowns
 * and mentions are counted correctly, so a `@` after them still maps to the right place.
 */
function caretContext(editor: Editor): { text: string; positions: number[] } {
    const { $from } = editor.state.selection;
    const start = $from.start();
    const positions: number[] = [];
    let text = '';
    $from.parent.forEach((child, offset) => {
        const childStart = start + offset;
        if (childStart >= $from.pos) return;
        if (child.isText) {
            for (let i = 0; i < child.text!.length; i++) positions.push(childStart + i);
            text += child.text;
        } else if (child.isLeaf) {
            positions.push(childStart);
            text += '￼';
        } else {
            child.forEach((grand, gOffset) => {
                for (let i = 0; i < (grand.text?.length ?? 0); i++) positions.push(childStart + 1 + gOffset + i);
                text += grand.text ?? '';
            });
        }
    });
    return { text, positions: positions.slice(0, text.length) };
}

/** Rich text for event and todo descriptions. Supports inline dropdowns and, for events, contact mentions with sharing. */
export function RichDescriptionField({ initial, fallbackText, placeholder, ariaLabel, onCommit, onChange, editable = true, mentions }: RichDescriptionFieldProps) {
    const t = useT();
    const contacts = useDataStore((s) => s.contacts);
    const eventId = mentions?.eventId ?? '';
    const canShare = !!mentions && !!eventId && canMentionInEvent(eventId);
    const baseId = eventId.split('_')[0];
    const session = mentions?.session;

    const plainAtMount = initial ? richDocToPlainText(initial) : fallbackText;
    const committedPlain = useRef<string>(plainAtMount);   // last value sent to onCommit
    const revokeBase = useRef<string>(plainAtMount);       // text the revoke question compares against
    const plainNow = useRef<string>(plainAtMount);
    const menuRef = useRef<MenuState | null>(null);
    const onChangeRef = useRef(onChange);
    useLayoutEffect(() => { onChangeRef.current = onChange; });
    const [menu, setMenu] = useState<MenuState | null>(null);
    const [, force] = useState(0);
    const [chips, setChips] = useState<EventMention[]>(() => parseEventMentions(plainAtMount));

    const setMenuBoth = (m: MenuState | null) => { menuRef.current = m; setMenu(m); };

    const startDoc: RichDoc = initial ?? (fallbackText ? storedTextToDoc(fallbackText) : EMPTY_RICH_DOC);

    /** Asks whether to revoke for people whose last mention is gone (only shares a mention made). */
    const settle = (next: string) => {
        const gone = removedMentions(revokeBase.current, next);
        revokeBase.current = next;
        if (gone.length > 0 && eventId) void handleRemovedContactMentions(baseId, gone);
    };

    const sync = (editor: Editor) => {
        plainNow.current = richDocToPlainText(editor.getJSON() as RichDoc);
        setChips(mentionsIn(editor.state.doc));
        force((n) => n + 1);
    };

    const pick = (editor: Editor, menuState: MenuState, row: ContactMentionItem) => {
        setMenuBoth(null);
        if (!mentions) return;
        // A blocked pick (private, not yours, no key) changes no text.
        if (!precheckEventMention({ eventId, contactId: row.id, isPrivate: mentions.isPrivate }).ok) return;
        editor.chain().focus().insertContentAt(
            { from: menuState.from, to: menuState.to },
            [{ type: 'eventMention', attrs: { id: row.id, label: row.label } }, { type: 'text', text: ' ' }],
        ).run();
        void shareEventViaMention({ eventId, contactId: row.id, label: row.label, isPrivate: mentions.isPrivate }).then((res) => {
            if (res.status === 'shared' && session) recordSessionPick(session, eventId, row.id);
        });
    };

    const removeMention = (editor: Editor, id: string) => {
        const ranges: Array<{ from: number; to: number }> = [];
        editor.state.doc.descendants((node, pos) => {
            if (node.type.name === 'eventMention' && node.attrs.id === id) ranges.push({ from: pos, to: pos + node.nodeSize });
            return true;
        });
        if (ranges.length === 0) return;
        const tr = editor.state.tr;
        for (const r of ranges.reverse()) tr.delete(r.from, r.to);
        editor.view.dispatch(tr);
        const next = richDocToPlainText(editor.getJSON() as RichDoc);
        if (!session) settle(next);
    };

    // The handlers below are created once, so they read the editor through this ref instead of the first render's null.
    const editorRef = useRef<Editor | null>(null);
    const editor: Editor | null = useEditor({
        onCreate({ editor: created }) {
            editorRef.current = created;
        },
        extensions: [
            StarterKit.configure({ heading: false, codeBlock: false, blockquote: false, horizontalRule: false }),
            Placeholder.configure({ placeholder }),
            InlineDropdown,
            EventMentionNode,
        ],
        content: startDoc,
        editable,
        immediatelyRender: false,
        onUpdate: ({ editor: ed }) => {
            sync(ed);
            onChangeRef.current?.(ed.getJSON() as RichDoc, plainNow.current);
            if (!canShare) return;
            const ctx = caretContext(ed);
            const trig = mentionTrigger(ctx.text, ctx.text.length);
            if (!trig) {
                if (menuRef.current) setMenuBoth(null);
                return;
            }
            const from = ctx.positions[trig.start];
            if (from === undefined) return;
            if (!menuRef.current) { resetContactsRequest(); ensureContactsLoaded(); }
            setMenuBoth({ from, to: ed.state.selection.from, query: trig.query, active: 0 });
        },
        onFocus: () => {
            if (!session) revokeBase.current = plainNow.current;
        },
        onBlur: ({ editor: ed }) => {
            setMenuBoth(null);
            const doc = ed.getJSON() as RichDoc;
            const plain = richDocToPlainText(doc);
            if (!session) settle(plain);
            if (plain !== committedPlain.current) {
                committedPlain.current = plain;
                onCommit(doc, plain);
            }
        },
        editorProps: {
            attributes: {
                role: canShare ? 'combobox' : 'textbox',
                'aria-label': ariaLabel,
                'aria-multiline': 'true',
                ...(canShare ? { 'aria-autocomplete': 'list' } : {}),
                class: 'min-h-[96px] w-full rounded-md border border-t2-line bg-transparent px-3 py-2 text-sm text-t2-ink outline-none',
            },
            handleKeyDown: (_view, event) => {
                const m = menuRef.current;
                if (!m || !editor) return false;
                const rows = mentionRows(contacts || [], m.query);
                if (event.key === 'Escape') { setMenuBoth(null); return true; }
                if (event.isComposing) return false;
                if (rows.length === 0) return false;
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    const n = rows.length;
                    setMenuBoth({ ...m, active: (m.active + (event.key === 'ArrowDown' ? 1 : n - 1)) % n });
                    return true;
                }
                if (event.key === 'Enter' || event.key === 'Tab') {
                    pick(editor, m, rows[m.active] ?? rows[0]);
                    return true;
                }
                return false;
            },
            handleDOMEvents: {
                contextmenu: (_view, event): boolean => {
                    const ed = editorRef.current;
                    if (!ed || ed.isDestroyed || !ed.isEditable) return false;
                    const e = event as MouseEvent;
                    return openDropdownMenu(ed, e.clientX, e.clientY) ? (e.preventDefault(), true) : false;
                },
            },
        },
    });

    // Closing the host without a blur must not skip the revoke question (kept edits only).
    useEffect(() => () => {
        if (session?.discarded) return;
        const gone = removedMentions(revokeBase.current, plainNow.current);
        if (gone.length > 0 && eventId) void handleRemovedContactMentions(baseId, gone);
    }, [eventId, baseId, session]);

    const rows = menu ? mentionRows(contacts || [], menu.query) : [];

    return (
        <div className="relative">
            <EditorContent editor={editor} />
            {menu && (
                <ul role="listbox" aria-label={t('mention.pickerLabel')} className="absolute left-0 right-0 top-full mt-1 z-20 max-h-48 overflow-y-auto rounded-xl border border-t2-line bg-t2-surface shadow-float p-1">
                    {rows.length === 0 && <li role="presentation" className="px-2 py-1.5 text-xs text-t2-ink-3">{t('mention.noContacts')}</li>}
                    {rows.map((r, i) => (
                        <li
                            key={r.id}
                            role="option"
                            aria-selected={i === menu.active}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => editor && pick(editor, menu, r)}
                            className={`flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer text-xs text-t2-ink ${i === menu.active ? 'bg-t2-hover' : ''}`}
                        >
                            <span className="font-medium">{r.username}</span>
                        </li>
                    ))}
                </ul>
            )}
            {chips.length > 0 && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-t2-ink-3" data-event-mentions>
                    <span>{t('mention.withLabel')}</span>
                    {chips.map((m) => (
                        <span key={m.id} className="inline-flex items-center gap-0.5">
                            <span>@{m.label}</span>
                            {canShare && editor && (
                                <button
                                    type="button"
                                    onClick={() => removeMention(editor, m.id)}
                                    aria-label={t('mention.removeMention', { name: m.label })}
                                    className="p-0.5 rounded-full text-t2-ink-3 hover:text-t2-ink"
                                >
                                    <X size={12} />
                                </button>
                            )}
                        </span>
                    ))}
                </div>
            )}
            {mentions?.eventId && editor && (
                <MentionShareToast
                    editor={null}
                    fileId={baseId}
                    zIndex={mentions.toastZIndex}
                    onUndo={async (h) => {
                        const ok = await undoEventMentionShare(mentions.eventId, h.contactId);
                        if (ok) {
                            removeMention(editor, h.contactId);
                            revokeBase.current = richDocToPlainText(editor.getJSON() as RichDoc); // cleared: no question
                        }
                        return ok;
                    }}
                    onRetry={async (h) => { await shareEventViaMention({ eventId: mentions.eventId, contactId: h.contactId, label: h.name, isPrivate: mentions.isPrivate }); }}
                />
            )}
        </div>
    );
}
