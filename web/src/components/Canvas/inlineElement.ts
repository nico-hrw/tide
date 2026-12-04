// Moves a floating text element back into the note flow, as paragraphs right after its anchor block.
// Uses the mounted TipTap editor (window.__tideEditor, set by Editor.tsx). Returns false if nothing was inserted.

interface EditorLike {
    isDestroyed?: boolean;
    state: { doc: { descendants: (fn: (node: { attrs?: { blockId?: string }; nodeSize: number }, pos: number) => boolean | void) => void; content: { size: number } } };
    chain: () => { focus: () => { insertContentAt: (pos: number, value: unknown) => { run: () => boolean } } };
}

export interface InlineImageAsset {
    assetId: string;
    bek: string;
    iv: string;
    mimeType: string;
    width?: number;
}

/** Puts a floating image back into the note flow as an image in a paragraph after its anchor block. */
export function insertImageInline(anchorBlockId: string, asset: InlineImageAsset): boolean {
    const editor = (typeof window !== 'undefined' ? (window as unknown as { __tideEditor?: EditorLike }).__tideEditor : null) ?? null;
    if (!editor || editor.isDestroyed) return false;
    let anchorEnd: number | null = null;
    editor.state.doc.descendants((node, pos) => {
        if (anchorEnd !== null) return false;
        if (node.attrs?.blockId === anchorBlockId) { anchorEnd = pos + node.nodeSize; return false; }
        return true;
    });
    const at = anchorEnd ?? editor.state.doc.content.size;
    const paragraph = {
        type: 'paragraph',
        attrs: { blockId: crypto.randomUUID() },
        content: [{ type: 'image', attrs: { src: null, assetId: asset.assetId, bek: asset.bek, iv: asset.iv, mimeType: asset.mimeType, width: asset.width ?? 300 } }],
    };
    editor.chain().focus().insertContentAt(at, paragraph).run();
    return true;
}

export function insertTextInline(anchorBlockId: string, content: string): boolean {
    const editor = (typeof window !== 'undefined' ? (window as unknown as { __tideEditor?: EditorLike }).__tideEditor : null) ?? null;
    if (!editor || editor.isDestroyed) return false;

    let anchorEnd: number | null = null;
    editor.state.doc.descendants((node, pos) => {
        if (anchorEnd !== null) return false;
        if (node.attrs?.blockId === anchorBlockId) {
            anchorEnd = pos + node.nodeSize;
            return false;
        }
        return true;
    });
    // Fall back to the end of the note if the anchor block is gone.
    const at = anchorEnd ?? editor.state.doc.content.size;

    const paragraphs = (content || '').split(/\r?\n/).map((line) => ({
        type: 'paragraph',
        attrs: { blockId: crypto.randomUUID() },
        content: line.length > 0 ? [{ type: 'text', text: line }] : [],
    }));
    if (paragraphs.length === 0) return false;

    editor.chain().focus().insertContentAt(at, paragraphs).run();
    return true;
}
