'use client';

import React, { useEffect, useMemo } from 'react';
import { Mark, mergeAttributes, type JSONContent } from '@tiptap/core';
import { EditorContent, ReactNodeViewRenderer, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Bold as TiptapBold } from '@tiptap/extension-bold';
import { Italic as TiptapItalic } from '@tiptap/extension-italic';
import { Strike as TiptapStrike } from '@tiptap/extension-strike';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { TextStyle } from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import Mention from '@tiptap/extension-mention';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { Highlight } from '../extensions/Highlight';
import { FontSize } from '../extensions/FontSize';
import { PageBreakNode } from '../extensions/PageBreakNode';
import { AnimatedEmoji } from '../extensions/AnimatedEmoji';
import { InlineCommentNode } from '../extensions/InlineCommentNode';
import { MathBlock, InlineMath } from '../extensions/MathBlock';
import { BlockId } from '../extensions/BlockId';
import { Anchor } from '../extensions/Anchor';
import { ResizableImage } from '../extensions/ResizableImage';
import { DateMentionExtension } from '../extensions/DateMentionExtension';
import { TaskMentionExtension } from '../extensions/TaskMentionExtension';
import { CalendarEventMentionExtension } from '../extensions/CalendarEventMentionExtension';
import { ViewMentionExtension } from '../extensions/ViewMentionExtension';
import { TableHeaderAligned, TableCellAligned } from '../extensions/TableCellAttrs';
import { TableFormulas } from '../extensions/TableFormulas';
import { InlineFormulas } from '../extensions/InlineFormulas';
import { VariablesBlock } from '../extensions/VariablesBlock';
import { ReferenceMark } from '../extensions/ReferenceMark';
import { PencilInkExtension } from '../extensions/PencilInkExtension';
import { MentionNodeView } from './MentionNodeView';
import { getCleanDocContent } from './editorUtils';
import { DIFF_MARK_NAME } from '@/lib/richDiff';

export interface NoteVersionRichViewProps {
    content: JSONContent | Record<string, unknown>;
}

const DiffMark = Mark.create({
    name: DIFF_MARK_NAME,
    excludes: '',

    addAttributes() {
        return {
            status: {
                default: 'added',
                parseHTML: (element) => element.getAttribute('data-diff') || 'added',
            },
        };
    },

    parseHTML() {
        return [{ tag: 'span[data-diff]' }];
    },

    renderHTML({ mark, HTMLAttributes }) {
        const status = mark.attrs.status === 'removed' ? 'removed' : 'added';
        const diffClass =
            status === 'removed'
                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-400 line-through rounded-[2px] border-b border-rose-400/60 dark:border-rose-500/50'
                : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 rounded-[2px] border-b border-emerald-400/60 dark:border-emerald-500/50';

        return [
            'span',
            mergeAttributes(HTMLAttributes, {
                'data-diff': status,
                class: diffClass,
            }),
            0,
        ];
    },
});

const READ_ONLY_PROSE_CLASS =
    'prose max-w-none w-full max-w-full focus:outline-none select-text ' +
    '[&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:mt-1 ' +
    '[&_ul[data-type="taskList"]]:list-none [&_ul[data-type="taskList"]]:pl-0 ' +
    '[&_li[data-type="taskItem"]]:flex [&_li[data-type="taskItem"]]:items-start ' +
    '[&_li[data-type="taskItem"]>label]:mr-2 [&_li[data-type="taskItem"]>label]:mt-1 ' +
    '[&_li[data-type="taskItem"]>div]:mt-[2px] ' +
    '[&_.tableWrapper]:overflow-x-auto [&_.tableWrapper]:max-w-full [&_.tableWrapper]:w-full ' +
    '[&_.tableWrapper]:my-4 [&_.tableWrapper]:overscroll-x-contain ' +
    '[&_table]:border-collapse [&_table]:table-fixed [&_table]:w-full [&_table]:my-4 ' +
    '[&_.tableWrapper_table]:my-0 [&_td]:relative [&_td]:min-w-[100px] [&_td]:break-words ' +
    '[&_th]:relative [&_th]:min-w-[100px] [&_th]:font-semibold [&_th]:break-words';

/** Read-only TipTap renderer for historical note versions and inline rich diffs. */
export const NoteVersionRichView: React.FC<NoteVersionRichViewProps> = ({ content }) => {
    const cleanContent = useMemo(
        () => (getCleanDocContent(content) as JSONContent | null) ?? { type: 'doc', content: [] },
        [content]
    );

    const extensions = useMemo(
        () => [
            StarterKit.configure({ italic: false, bold: false, strike: false, undoRedo: false }),
            TaskList.configure({ HTMLAttributes: { class: 'not-prose pl-0' } }),
            TaskItem.configure({ nested: true }),
            TiptapItalic.configure({ HTMLAttributes: { class: 'italic' } }),
            TiptapBold.configure({ HTMLAttributes: { class: 'font-bold' } }),
            TiptapStrike.configure({ HTMLAttributes: { class: 'line-through' } }),
            TextStyle,
            Color,
            Highlight.configure({ multicolor: true }),
            FontSize,
            PageBreakNode,
            AnimatedEmoji,
            Mention.extend({
                addAttributes: () => ({
                    id: { default: null, parseHTML: (el) => el.getAttribute('data-id') },
                    label: {
                        default: null,
                        parseHTML: (el) => el.getAttribute('data-label') || el.innerText.replace(/^@/, ''),
                    },
                    isGhost: { default: false, parseHTML: (el) => el.getAttribute('data-is-ghost') === 'true' },
                    type: { default: 'note', parseHTML: (el) => el.getAttribute('data-type-link') || 'note' },
                    start: { default: null, parseHTML: (el) => el.getAttribute('data-start') },
                    safe: { default: null, parseHTML: (el) => el.getAttribute('data-safe') },
                    shareable: {
                        default: false,
                        parseHTML: (el) => el.getAttribute('data-shareable') === 'true',
                        renderHTML: (attrs) => (attrs.shareable === true ? { 'data-shareable': 'true' } : {}),
                    },
                }),
                parseHTML: () => [
                    { tag: 'mark[data-type="mention"]' },
                    { tag: 'mark.mention' },
                    { tag: 'span[data-type="mention"]' },
                ],
                renderHTML: ({ node, HTMLAttributes }) => {
                    const id = node.attrs.id || '';
                    const isGhost =
                        node.attrs.isGhost === true ||
                        node.attrs.isGhost === 'true' ||
                        String(id).startsWith('ghost-');
                    const colorClass = isGhost
                        ? 'bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-slate-400'
                        : node.attrs.type === 'event'
                          ? 'bg-blue-100 text-blue-700'
                          : 'bg-purple-100 text-purple-700';
                    return [
                        'mark',
                        mergeAttributes(HTMLAttributes, {
                            'data-type': 'mention',
                            'data-id': id,
                            'data-label': node.attrs.label || 'Unknown',
                            'data-is-ghost': String(isGhost),
                            'data-type-link': node.attrs.type || 'note',
                            'data-start': node.attrs.start,
                            class: `px-1.5 py-0.5 rounded-md font-medium mention transition-colors ${colorClass}`,
                        }),
                        `@${node.attrs.label || 'Unknown'}`,
                    ];
                },
                addNodeView: () => ReactNodeViewRenderer(MentionNodeView),
            }),
            InlineCommentNode,
            MathBlock,
            InlineMath,
            BlockId,
            Anchor,
            DateMentionExtension,
            TaskMentionExtension,
            CalendarEventMentionExtension,
            ViewMentionExtension,
            ResizableImage,
            Table.configure({ resizable: false, renderWrapper: true }),
            TableRow,
            TableHeaderAligned,
            TableCellAligned,
            TableFormulas,
            InlineFormulas,
            VariablesBlock,
            ReferenceMark,
            PencilInkExtension,
            DiffMark,
        ],
        []
    );

    const editor = useEditor({
        extensions,
        content: cleanContent,
        editable: false,
        immediatelyRender: false,
        editorProps: {
            attributes: {
                class: READ_ONLY_PROSE_CLASS,
            },
        },
    });

    useEffect(() => {
        if (!editor || editor.isDestroyed) return;
        editor.commands.setContent(cleanContent, { emitUpdate: false });
    }, [editor, cleanContent]);

    return <EditorContent editor={editor} className="w-full max-w-full" />;
};

export default NoteVersionRichView;
