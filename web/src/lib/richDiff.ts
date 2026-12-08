import type { JSONContent } from '@tiptap/core';
import { myersDiff } from './diff';

export const DIFF_MARK_NAME = 'diffMark';

type DiffStatus = 'added' | 'removed';
type MarkItem = NonNullable<JSONContent['marks']>[number];

const INLINE_TOKEN_RE = /(\r\n|\n|[ \t]+|[\p{L}\p{N}_]+|[^\p{L}\p{N}_\s])/gu;
const TEXTBLOCK_TYPES = new Set(['paragraph', 'heading', 'codeBlock']);
const CONTAINER_BLOCK_TYPES = new Set(['bulletList', 'orderedList', 'taskList', 'blockquote']);
const LIST_ITEM_TYPES = new Set(['listItem', 'taskItem']);

interface InlineToken {
    kind: 'text' | 'node';
    key: string;
    text?: string;
    marks?: MarkItem[];
    node?: JSONContent;
}

/** Returns true when content is a TipTap document object. */
export function isRichTipTapDoc(content: unknown): content is JSONContent {
    if (!content || typeof content !== 'object' || Array.isArray(content)) return false;
    const rec = content as Record<string, unknown>;
    return rec.type === 'doc' && (rec.content === undefined || Array.isArray(rec.content));
}

function normalizeDoc(doc: JSONContent | Record<string, unknown> | null | undefined): JSONContent {
    if (!doc || typeof doc !== 'object') return { type: 'doc', content: [] };
    const rec = doc as Record<string, unknown>;
    const cleaned = '__yjs' in rec ? (() => {
        const copy = { ...rec };
        delete copy.__yjs;
        return copy;
    })() : rec;
    if (!isRichTipTapDoc(cleaned)) return { type: 'doc', content: [] };
    return {
        ...cleaned,
        type: 'doc',
        content: Array.isArray(cleaned.content) ? cleaned.content : [],
    };
}

function withDiffMark(marks: MarkItem[] | undefined, status: DiffStatus): MarkItem[] {
    const existing = marks ? marks.map((m) => ({ ...m })) : [];
    const hasDiff = existing.some((m) => m.type === DIFF_MARK_NAME);
    if (!hasDiff) {
        existing.push({ type: DIFF_MARK_NAME, attrs: { status } });
    }
    return existing;
}

function addDiffMarkToTextNode(node: JSONContent, status: DiffStatus): JSONContent {
    if (node.type !== 'text' || !node.text) return { ...node };
    return {
        ...node,
        marks: withDiffMark(node.marks, status),
    };
}

/** Recursively clones a node and marks all text descendants with the given diff status. */
function markSubtree(node: JSONContent, status: DiffStatus): JSONContent {
    if (node.type === 'text') {
        return addDiffMarkToTextNode(node, status);
    }
    const cloned: JSONContent = { ...node };
    if (Array.isArray(node.content)) {
        cloned.content = node.content
            .filter((child) => !(child.type === 'text' && !child.text))
            .map((child) => markSubtree(child, status));
    }
    return cloned;
}

function tokenizeInline(nodes: JSONContent[]): InlineToken[] {
    const tokens: InlineToken[] = [];
    for (const node of nodes) {
        if (node.type === 'text') {
            if (!node.text) continue;
            const segments = node.text.match(INLINE_TOKEN_RE) ?? [node.text];
            for (const seg of segments) {
                if (!seg) continue;
                tokens.push({
                    kind: 'text',
                    key: seg,
                    text: seg,
                    marks: node.marks,
                });
            }
        } else {
            tokens.push({
                kind: 'node',
                key: JSON.stringify(node),
                node,
            });
        }
    }
    return tokens;
}

function tokenToNode(token: InlineToken, status?: DiffStatus): JSONContent | null {
    if (token.kind === 'text') {
        if (!token.text) return null;
        const marks = status ? withDiffMark(token.marks, status) : token.marks;
        return marks && marks.length > 0
            ? { type: 'text', text: token.text, marks }
            : { type: 'text', text: token.text };
    }
    return token.node ? { ...token.node } : null;
}

function coalesceTextNodes(nodes: JSONContent[]): JSONContent[] {
    const out: JSONContent[] = [];
    let prevMarksKey: string | null = null;

    for (const node of nodes) {
        if (node.type === 'text') {
            if (!node.text) continue;
            const marksKey = JSON.stringify(node.marks ?? []);
            const prev = out[out.length - 1];
            if (prev && prev.type === 'text' && prevMarksKey === marksKey) {
                prev.text = (prev.text ?? '') + node.text;
            } else {
                out.push({ ...node });
                prevMarksKey = marksKey;
            }
        } else {
            out.push(node);
            prevMarksKey = null;
        }
    }
    return out;
}

function diffInlineContent(oldNodes: JSONContent[], newNodes: JSONContent[]): JSONContent[] {
    const oldTokens = tokenizeInline(oldNodes);
    const newTokens = tokenizeInline(newNodes);
    const ops = myersDiff(
        oldTokens.map((t) => t.key),
        newTokens.map((t) => t.key)
    );

    const out: JSONContent[] = [];
    const removedBuf: JSONContent[] = [];
    const addedBuf: JSONContent[] = [];

    const flushEdits = () => {
        for (const n of removedBuf) out.push(n);
        for (const n of addedBuf) out.push(n);
        removedBuf.length = 0;
        addedBuf.length = 0;
    };

    let oldIdx = 0;
    let newIdx = 0;
    for (const op of ops) {
        if (op.type === 'equal') {
            flushEdits();
            const node = tokenToNode(newTokens[newIdx]);
            if (node) out.push(node);
            oldIdx++;
            newIdx++;
        } else if (op.type === 'removed') {
            const node = tokenToNode(oldTokens[oldIdx], 'removed');
            if (node) removedBuf.push(node);
            oldIdx++;
        } else {
            const node = tokenToNode(newTokens[newIdx], 'added');
            if (node) addedBuf.push(node);
            newIdx++;
        }
    }
    flushEdits();

    return coalesceTextNodes(out);
}

function diffTableRow(oldRow: JSONContent, newRow: JSONContent): JSONContent {
    const oldCells = oldRow.content ?? [];
    const newCells = newRow.content ?? [];
    const mergedCells: JSONContent[] = newCells.map((newCell, idx) => {
        const oldCell = oldCells[idx];
        if (oldCell.type === newCell.type) {
            return {
                ...newCell,
                content: diffNodeList(oldCell.content ?? [], newCell.content ?? []),
            };
        }
        const combinedContent = [
            ...markSubtree(oldCell, 'removed').content ?? [],
            ...markSubtree(newCell, 'added').content ?? [],
        ];
        return {
            ...newCell,
            content: combinedContent.length > 0 ? combinedContent : newCell.content,
        };
    });
    return {
        ...newRow,
        content: mergedCells,
    };
}

function diffBlockPair(oldNode: JSONContent, newNode: JSONContent): JSONContent[] {
    const type = oldNode.type;
    if (type && type === newNode.type) {
        if (TEXTBLOCK_TYPES.has(type)) {
            const content = diffInlineContent(oldNode.content ?? [], newNode.content ?? []);
            const result: JSONContent = { ...newNode };
            if (content.length > 0) result.content = content;
            else delete result.content;
            return [result];
        }
        if (CONTAINER_BLOCK_TYPES.has(type) || type === 'table') {
            return [{
                ...newNode,
                content: diffNodeList(oldNode.content ?? [], newNode.content ?? []),
            }];
        }
        if (LIST_ITEM_TYPES.has(type)) {
            return [{
                ...newNode,
                attrs: newNode.attrs ? { ...newNode.attrs } : undefined,
                content: diffNodeList(oldNode.content ?? [], newNode.content ?? []),
            }];
        }
        if (type === 'tableRow' && (oldNode.content?.length ?? 0) === (newNode.content?.length ?? 0)) {
            return [diffTableRow(oldNode, newNode)];
        }
    }
    return [markSubtree(oldNode, 'removed'), markSubtree(newNode, 'added')];
}

function diffNodeList(oldNodes: JSONContent[], newNodes: JSONContent[]): JSONContent[] {
    const ops = myersDiff(
        oldNodes.map((n) => JSON.stringify(n)),
        newNodes.map((n) => JSON.stringify(n))
    );

    const out: JSONContent[] = [];
    const removedRun: JSONContent[] = [];
    const addedRun: JSONContent[] = [];

    const flushRun = () => {
        const pairCount = Math.min(removedRun.length, addedRun.length);
        for (let i = 0; i < pairCount; i++) {
            out.push(...diffBlockPair(removedRun[i], addedRun[i]));
        }
        for (let i = pairCount; i < removedRun.length; i++) {
            out.push(markSubtree(removedRun[i], 'removed'));
        }
        for (let i = pairCount; i < addedRun.length; i++) {
            out.push(markSubtree(addedRun[i], 'added'));
        }
        removedRun.length = 0;
        addedRun.length = 0;
    };

    let oldIdx = 0;
    let newIdx = 0;
    for (const op of ops) {
        if (op.type === 'equal') {
            flushRun();
            out.push(newNodes[newIdx]);
            oldIdx++;
            newIdx++;
        } else if (op.type === 'removed') {
            removedRun.push(oldNodes[oldIdx]);
            oldIdx++;
        } else {
            addedRun.push(newNodes[newIdx]);
            newIdx++;
        }
    }
    flushRun();

    return out;
}

/** Builds a schema-valid TipTap JSON diff document between oldDoc and newDoc. */
export function buildRichDiffDoc(
    oldDoc: JSONContent | Record<string, unknown> | null,
    newDoc: JSONContent | Record<string, unknown> | null
): JSONContent {
    const normOld = normalizeDoc(oldDoc);
    const normNew = normalizeDoc(newDoc);
    return {
        type: 'doc',
        ...(normNew.attrs ? { attrs: normNew.attrs } : {}),
        content: diffNodeList(normOld.content ?? [], normNew.content ?? []),
    };
}
