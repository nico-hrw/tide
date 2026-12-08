import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/core';
import { buildRichDiffDoc, DIFF_MARK_NAME, isRichTipTapDoc } from '../richDiff';

function collectNodes(node: JSONContent, predicate: (n: JSONContent) => boolean): JSONContent[] {
    const found: JSONContent[] = [];
    if (predicate(node)) found.push(node);
    if (Array.isArray(node.content)) {
        for (const child of node.content) {
            found.push(...collectNodes(child, predicate));
        }
    }
    return found;
}

function getDiffStatus(node: JSONContent): string | undefined {
    return node.marks?.find((m) => m.type === DIFF_MARK_NAME)?.attrs?.status as string | undefined;
}

describe('isRichTipTapDoc', () => {
    it('recognizes valid TipTap doc objects and rejects primitives/other objects', () => {
        expect(isRichTipTapDoc({ type: 'doc', content: [] })).toBe(true);
        expect(isRichTipTapDoc({ type: 'doc' })).toBe(true);
        expect(isRichTipTapDoc(null)).toBe(false);
        expect(isRichTipTapDoc('hello')).toBe(false);
        expect(isRichTipTapDoc({ type: 'paragraph' })).toBe(false);
    });
});

describe('buildRichDiffDoc', () => {
    it('preserves headings and applies inline diffMark on changed words', () => {
        const oldDoc: JSONContent = {
            type: 'doc',
            content: [
                { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Projekt Plan' }] },
                { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Phase Eins' }] },
            ],
        };
        const newDoc: JSONContent = {
            type: 'doc',
            content: [
                { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Projekt Übersicht' }] },
                { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Phase Eins' }] },
            ],
        };

        const diff = buildRichDiffDoc(oldDoc, newDoc);
        const headings = collectNodes(diff, (n) => n.type === 'heading');
        expect(headings).toHaveLength(2);
        expect(headings[0].attrs?.level).toBe(1);

        const h1Texts = headings[0].content ?? [];
        expect(h1Texts.find((t) => t.text?.includes('Plan'))).toMatchObject({
            marks: [{ type: DIFF_MARK_NAME, attrs: { status: 'removed' } }],
        });
        expect(h1Texts.find((t) => t.text?.includes('Übersicht'))).toMatchObject({
            marks: [{ type: DIFF_MARK_NAME, attrs: { status: 'added' } }],
        });
        expect(headings[1].content?.[0]).toEqual({ type: 'text', text: 'Phase Eins' });
    });

    it('preserves bulletList, orderedList, and taskList structures with item-level diffs', () => {
        const oldDoc: JSONContent = {
            type: 'doc',
            content: [
                {
                    type: 'bulletList',
                    content: [
                        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Alt Punkt' }] }] },
                        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Gelöscht' }] }] },
                    ],
                },
                {
                    type: 'taskList',
                    content: [
                        { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Aufgabe 1' }] }] },
                    ],
                },
            ],
        };
        const newDoc: JSONContent = {
            type: 'doc',
            content: [
                {
                    type: 'bulletList',
                    content: [
                        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Neu Punkt' }] }] },
                    ],
                },
                {
                    type: 'taskList',
                    content: [
                        { type: 'taskItem', attrs: { checked: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Aufgabe 1' }] }] },
                        { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Aufgabe 2' }] }] },
                    ],
                },
            ],
        };

        const diff = buildRichDiffDoc(oldDoc, newDoc);
        const bulletLists = collectNodes(diff, (n) => n.type === 'bulletList');
        const taskLists = collectNodes(diff, (n) => n.type === 'taskList');
        expect(bulletLists).toHaveLength(1);
        expect(taskLists).toHaveLength(1);

        const bulletItems = bulletLists[0].content ?? [];
        expect(bulletItems).toHaveLength(2);
        const secondBulletText = collectNodes(bulletItems[1], (n) => n.type === 'text')[0];
        expect(getDiffStatus(secondBulletText)).toBe('removed');

        const taskItems = taskLists[0].content ?? [];
        expect(taskItems).toHaveLength(2);
        expect(taskItems[0].attrs?.checked).toBe(true);
        const addedTaskText = collectNodes(taskItems[1], (n) => n.type === 'text')[0];
        expect(getDiffStatus(addedTaskText)).toBe('added');
    });

    it('preserves table structure with cell-level diffs and added/removed rows', () => {
        const makeRow = (a: string, b: string, cellType = 'tableCell'): JSONContent => ({
            type: 'tableRow',
            content: [
                { type: cellType, content: [{ type: 'paragraph', content: [{ type: 'text', text: a }] }] },
                { type: cellType, content: [{ type: 'paragraph', content: [{ type: 'text', text: b }] }] },
            ],
        });

        const oldDoc: JSONContent = {
            type: 'doc',
            content: [
                {
                    type: 'table',
                    content: [
                        makeRow('Name', 'Wert', 'tableHeader'),
                        makeRow('Alpha', '10'),
                    ],
                },
            ],
        };
        const newDoc: JSONContent = {
            type: 'doc',
            content: [
                {
                    type: 'table',
                    content: [
                        makeRow('Name', 'Wert', 'tableHeader'),
                        makeRow('Alpha', '20'),
                        makeRow('Beta', '30'),
                    ],
                },
            ],
        };

        const diff = buildRichDiffDoc(oldDoc, newDoc);
        const tables = collectNodes(diff, (n) => n.type === 'table');
        expect(tables).toHaveLength(1);
        const rows = tables[0].content ?? [];
        expect(rows).toHaveLength(3);

        const row1Cell2Texts = collectNodes(rows[1].content![1], (n) => n.type === 'text');
        expect(row1Cell2Texts.some((t) => t.text === '10' && getDiffStatus(t) === 'removed')).toBe(true);
        expect(row1Cell2Texts.some((t) => t.text === '20' && getDiffStatus(t) === 'added')).toBe(true);

        const row2Texts = collectNodes(rows[2], (n) => n.type === 'text');
        expect(row2Texts.every((t) => getDiffStatus(t) === 'added')).toBe(true);
    });

    it('preserves existing inline marks alongside diffMark', () => {
        const oldDoc: JSONContent = {
            type: 'doc',
            content: [
                {
                    type: 'paragraph',
                    content: [
                        { type: 'text', text: 'Wichtig', marks: [{ type: 'bold' }] },
                        { type: 'text', text: ' link', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] },
                    ],
                },
            ],
        };
        const newDoc: JSONContent = {
            type: 'doc',
            content: [
                {
                    type: 'paragraph',
                    content: [
                        { type: 'text', text: 'Sehr', marks: [{ type: 'italic' }] },
                        { type: 'text', text: ' link', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] },
                    ],
                },
            ],
        };

        const diff = buildRichDiffDoc(oldDoc, newDoc);
        const texts = collectNodes(diff, (n) => n.type === 'text');
        const removed = texts.find((t) => t.text === 'Wichtig');
        const added = texts.find((t) => t.text === 'Sehr');
        expect(removed?.marks).toEqual([
            { type: 'bold' },
            { type: DIFF_MARK_NAME, attrs: { status: 'removed' } },
        ]);
        expect(added?.marks).toEqual([
            { type: 'italic' },
            { type: DIFF_MARK_NAME, attrs: { status: 'added' } },
        ]);
    });

    it('never emits empty text nodes', () => {
        const oldDoc: JSONContent = {
            type: 'doc',
            content: [
                { type: 'paragraph', content: [{ type: 'text', text: '' }, { type: 'text', text: 'Hallo' }] },
            ],
        };
        const newDoc: JSONContent = {
            type: 'doc',
            content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Welt' }, { type: 'text', text: '' }] },
            ],
        };

        const diff = buildRichDiffDoc(oldDoc, newDoc);
        const emptyTextNodes = collectNodes(diff, (n) => n.type === 'text' && (!n.text || n.text.length === 0));
        expect(emptyTextNodes).toHaveLength(0);
    });

    it('emits zero diffMarks for identical docs and handles incompatible block replacements', () => {
        const docA: JSONContent = {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Unverändert' }] }],
        };
        const sameDiff = buildRichDiffDoc(docA, docA);
        const markedInSame = collectNodes(sameDiff, (n) => Boolean(getDiffStatus(n)));
        expect(markedInSame).toHaveLength(0);

        const docB: JSONContent = {
            type: 'doc',
            content: [
                {
                    type: 'table',
                    content: [
                        {
                            type: 'tableRow',
                            content: [{ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Zelle' }] }] }],
                        },
                    ],
                },
            ],
        };
        const replacedDiff = buildRichDiffDoc(docA, docB);
        expect(replacedDiff.content).toHaveLength(2);
        expect(replacedDiff.content?.[0].type).toBe('paragraph');
        expect(replacedDiff.content?.[1].type).toBe('table');
    });
});
