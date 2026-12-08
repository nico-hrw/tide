/** TipTap JSON document as stored for a rich description. */
export interface RichDoc {
    type: 'doc';
    content?: RichNode[];
}

export interface RichNode {
    type: string;
    text?: string;
    attrs?: Record<string, unknown>;
    content?: RichNode[];
}

/**
 * Same token syntax as lib/eventMentions.ts: `[@name](tide://contact/<id>)`. Kept here as a plain pattern so this
 * module stays free of component imports.
 */
const MENTION_TOKEN = /\[@([^\[\]]+)\]\(tide:\/\/contact\/([^)\s]+)\)/g;

export function mentionToken(id: string, label: string): string {
    return `[@${label}](tide://contact/${id})`;
}

/** Accepts only a TipTap doc object; anything else (including legacy plain text) yields null. */
export function parseRichDoc(raw: unknown): RichDoc | null {
    if (!raw || typeof raw !== 'object') return null;
    const d = raw as Partial<RichDoc>;
    if (d.type !== 'doc') return null;
    if (d.content !== undefined && !Array.isArray(d.content)) return null;
    return d as RichDoc;
}

/**
 * Plain-text mirror of a rich doc, stored in `description`. Paragraphs and list items become lines, so the
 * server-side text, search and exports stay readable without the editor.
 */
export function richDocToPlainText(doc: RichDoc | null | undefined): string {
    if (!doc?.content) return '';
    const lines: string[] = [];
    const walk = (node: RichNode): string => {
        if (node.type === 'text') return node.text ?? '';
        if (node.type === 'eventMention') return mentionToken(String(node.attrs?.id ?? ''), String(node.attrs?.label ?? ''));
        // A dropdown chip is an atom: its text is the label. Older chips kept the text as a child instead.
        if (node.type === 'inlineDropdown' && node.attrs?.label) return String(node.attrs.label);
        return (node.content ?? []).map(walk).join('');
    };
    for (const block of doc.content) {
        lines.push(walk(block));
    }
    return lines.join('\n').replace(/\n+$/, '');
}

/** Empty document as the editor starts with. */
export const EMPTY_RICH_DOC: RichDoc = { type: 'doc', content: [{ type: 'paragraph' }] };

/** A rich doc without any text is treated as empty, so an untouched field saves nothing. */
export function isRichDocEmpty(doc: RichDoc | null | undefined): boolean {
    return richDocToPlainText(doc).trim() === '';
}

/**
 * Builds the rich doc from the stored description (legacy text or text with mention tokens). Each token becomes an
 * `eventMention` node, everything else stays text. `richDocToPlainText` reverses this exactly.
 */
export function storedTextToDoc(stored: string): RichDoc {
    const lines = (stored || '').split('\n');
    const content: RichNode[] = lines.map((line) => {
        const parts: RichNode[] = [];
        let last = 0;
        for (const m of line.matchAll(MENTION_TOKEN)) {
            const at = m.index ?? 0;
            if (at > last) parts.push({ type: 'text', text: line.slice(last, at) });
            parts.push({ type: 'eventMention', attrs: { id: m[2], label: m[1] } });
            last = at + m[0].length;
        }
        if (last < line.length) parts.push({ type: 'text', text: line.slice(last) });
        return parts.length > 0 ? { type: 'paragraph', content: parts } : { type: 'paragraph' };
    });
    return { type: 'doc', content };
}
