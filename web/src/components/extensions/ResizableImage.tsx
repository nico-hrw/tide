import Image from '@tiptap/extension-image';
import { ReactNodeViewRenderer, NodeViewWrapper } from '@tiptap/react';
import React, { useEffect, useRef, useState } from 'react';
import { Move, Trash2 } from 'lucide-react';
import { loadNoteImage } from '@/lib/noteImageAssets';
import { ElementMenu, ElementMenuItem, ElementMenuSeparator } from '@/components/Canvas/ElementMenu';

/** Props the node view needs from TipTap (typed here so no `any` is added). */
interface ImageNodeViewProps {
    node: { attrs: Record<string, unknown>; nodeSize: number };
    updateAttributes: (attrs: Record<string, unknown>) => void;
    selected: boolean;
    getPos?: () => number | undefined;
    editor?: {
        state: {
            doc: {
                resolve: (pos: number) => { parent: { attrs: Record<string, unknown> } };
                descendants: (fn: (node: { attrs?: Record<string, unknown> }, pos: number) => boolean | void) => void;
            };
        };
        chain: () => {
            focus: () => {
                insertContentAt: (range: { from: number; to: number }, content: Record<string, unknown>) => { run: () => boolean };
            };
        };
    };
    deleteNode?: () => void;
}

/** Detail of the 'tide:float-image' event. `handled` is set by the listener that adds the floating element. */
export interface FloatImageDetail {
    anchorBlockId: string;
    assetId: string;
    bek: string;
    iv: string;
    mimeType: string;
    width: number;
    handled: boolean;
}

const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|gif|webp|avif);base64,[A-Za-z0-9+/]+={0,2}$/i;
const SAFE_RELATIVE_IMAGE_RE = /^\/[^/\\]/;
const SAFE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_DIMENSION_RE = /^\d+(\.\d+)?(px|%)?$/;

function sanitizeImageSrc(src: unknown): string | null {
    if (typeof src !== 'string') {
        return null;
    }
    const trimmed = src.trim();
    if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) {
        return null;
    }
    if (SAFE_RELATIVE_IMAGE_RE.test(trimmed)) {
        return trimmed;
    }
    if (SAFE_DATA_IMAGE_RE.test(trimmed)) {
        return trimmed;
    }
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            return trimmed;
        }
        if (parsed.protocol === 'blob:' && !/^blob:javascript:/i.test(trimmed)) {
            return trimmed;
        }
    } catch {
        return null;
    }
    return null;
}

function sanitizeDimension(value: unknown): string | number | null {
    if (typeof value === 'number') {
        return Number.isFinite(value) && value >= 0 ? value : null;
    }
    if (typeof value === 'string') {
        const trimmed = value.trim();
        return SAFE_DIMENSION_RE.test(trimmed) ? trimmed : null;
    }
    return null;
}

function formatCssDimension(value: string | number | null): string {
    if (value === null) {
        return 'auto';
    }
    if (typeof value === 'number' || /^\d+(\.\d+)?$/.test(value)) {
        return `${value}px`;
    }
    return value;
}

const ImageNodeView = ({ node, updateAttributes, selected, getPos, editor, deleteNode }: ImageNodeViewProps) => {
    const { src, alt, title, width, height, assetId, bek, iv, mimeType } = node.attrs as Record<string, string | number | null | undefined>;
    const safeSrc = sanitizeImageSrc(src);
    const [assetSrc, setAssetSrc] = useState<string | null>(null);
    const [assetFailed, setAssetFailed] = useState(false);
    const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
    useEffect(() => {
        if (safeSrc || !assetId || !bek || !iv || !SAFE_UUID_RE.test(String(assetId))) return;
        let cancelled = false;
        loadNoteImage({ assetId: String(assetId), bekBase64: String(bek), ivBase64: String(iv), mimeType: String(mimeType || 'image/png') })
            .then((url) => { if (!cancelled) setAssetSrc(url); })
            .catch(() => { if (!cancelled) setAssetFailed(true); });
        return () => { cancelled = true; };
    }, [safeSrc, assetId, bek, iv, mimeType]);
    const displaySrc = safeSrc || assetSrc;
    // Frei schweben: the floating element takes over the image, so the inline node is removed only once it was added.
    const floatFree = () => {
        const pos = getPos?.();
        let anchorBlockId: string | null = null;
        let needsReplacementParagraph = false;
        if (typeof pos === 'number' && editor) {
            try {
                const resolved = editor.state.doc.resolve(pos);
                anchorBlockId = String(resolved.parent?.attrs?.blockId ?? '') || null;
                if (!anchorBlockId) {
                    let precedingBlockId: string | null = null;
                    let followingBlockId: string | null = null;
                    editor.state.doc.descendants((n, p) => {
                        if (p === pos) return false;
                        const bid = typeof n.attrs?.blockId === 'string' && n.attrs.blockId ? n.attrs.blockId : null;
                        if (!bid) return true;
                        if (p < pos) {
                            precedingBlockId = bid;
                        } else if (!followingBlockId) {
                            followingBlockId = bid;
                        }
                        return true;
                    });
                    anchorBlockId = precedingBlockId || followingBlockId;
                }
            } catch {
                anchorBlockId = null;
            }
            if (!anchorBlockId) {
                anchorBlockId = crypto.randomUUID();
                needsReplacementParagraph = true;
            }
        }
        setMenu(null);
        if (!anchorBlockId || !assetId || !bek || !iv) return;
        const numericWidth = typeof width === 'number' ? width : parseFloat(String(width ?? ''));
        const detail: FloatImageDetail = {
            anchorBlockId,
            assetId: String(assetId),
            bek: String(bek),
            iv: String(iv),
            mimeType: String(mimeType || 'image/png'),
            width: Number.isFinite(numericWidth) && numericWidth > 0 ? numericWidth : 300,
            handled: false,
        };
        window.dispatchEvent(new CustomEvent('tide:float-image', { detail }));
        if (detail.handled) {
            if (needsReplacementParagraph && typeof pos === 'number' && editor) {
                editor.chain().focus().insertContentAt(
                    { from: pos, to: pos + node.nodeSize },
                    { type: 'paragraph', attrs: { blockId: anchorBlockId } }
                ).run();
            } else {
                deleteNode?.();
            }
        }
    };
    const safeWidth = sanitizeDimension(width);
    const safeHeight = sanitizeDimension(height);
    const cssWidth = formatCssDimension(safeWidth);
    const cssHeight = formatCssDimension(safeHeight);
    const [isResizing, setIsResizing] = useState(false);
    const imgRef = useRef<HTMLImageElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>, pos: string) => {
        e.preventDefault();
        e.stopPropagation();
        const target = e.currentTarget;
        const pointerId = e.pointerId;
        try {
            target.setPointerCapture(pointerId);
        } catch {
            // ignore if unsupported
        }

        const startX = e.clientX;
        const startWidth = imgRef.current?.offsetWidth || 0;

        const handlePointerMove = (pointerMoveEvent: PointerEvent) => {
            setIsResizing(true);
            const currentX = pointerMoveEvent.clientX;
            const delta = pos === 'right' ? currentX - startX : startX - currentX;
            const newWidth = Math.max(50, startWidth + delta);
            updateAttributes({ width: newWidth });
        };

        const handlePointerUp = () => {
            setIsResizing(false);
            try {
                if (target.hasPointerCapture(pointerId)) {
                    target.releasePointerCapture(pointerId);
                }
            } catch {
                // ignore
            }
            window.removeEventListener('pointermove', handlePointerMove);
            window.removeEventListener('pointerup', handlePointerUp);
            window.removeEventListener('pointercancel', handlePointerUp);
        };

        window.addEventListener('pointermove', handlePointerMove);
        window.addEventListener('pointerup', handlePointerUp);
        window.addEventListener('pointercancel', handlePointerUp);
    };

    return (
        <NodeViewWrapper 
            as="span"
            className={`relative inline-block align-bottom max-w-full box-border ${selected ? 'ProseMirror-selectednode' : ''}`}
            draggable="true" 
            data-drag-handle="true"
            data-resizable-image="true"
            ref={containerRef}
            onContextMenu={assetId ? (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); setMenu({ x: e.clientX, y: e.clientY }); } : undefined}
            style={{
                width: cssWidth,
                maxWidth: '100%',
                boxSizing: 'border-box',
                lineHeight: 0
            }}
        >
            {menu && (
                <ElementMenu x={menu.x} y={menu.y} minWidth={200} onClose={() => setMenu(null)}>
                    <ElementMenuItem icon={<Move size={14} />} label="Frei schweben" onSelect={floatFree} />
                    <ElementMenuSeparator />
                    <ElementMenuItem icon={<Trash2 size={14} />} label="Entfernen" danger onSelect={() => { setMenu(null); deleteNode?.(); }} />
                </ElementMenu>
            )}

            {displaySrc ? (
                <img
                    ref={imgRef}
                    src={displaySrc}
                    alt={alt == null ? undefined : String(alt)}
                    title={title == null ? undefined : String(title)}
                    draggable="true"
                    style={{
                        width: cssWidth,
                        height: cssHeight,
                        maxWidth: '100%',
                        boxSizing: 'border-box',
                        objectFit: 'contain',
                        outline: selected && !isResizing ? '3px solid #a855f7' : 'none',
                        outlineOffset: '2px', // Use outline for cleaner selection box without layout shifting
                        borderRadius: '4px',
                        cursor: isResizing ? 'ew-resize' : 'grab',
                        display: 'block'
                    }}
                />
            ) : assetId && !assetFailed ? (
                // Still loading: a plain placeholder, no icon and no border.
                <span className="inline-block rounded bg-t2-sub" style={{ width: cssWidth === 'auto' ? 240 : cssWidth, height: 120 }} />
            ) : (
                <span
                    className="inline-flex items-center px-3 py-2 text-xs opacity-70 border rounded"
                    style={{ lineHeight: 'normal' }}
                >
                    {assetId ? 'Bild konnte nicht geladen werden' : (alt || 'Unsafe image blocked')}
                </span>
            )}

            {/* Resize Handles - Only visible when selected */}
            {selected && displaySrc && (
                <>
                    <div
                        className="absolute -right-2 top-1/2 -translate-y-1/2 w-4 h-10 bg-t2-accent rounded-full cursor-ew-resize opacity-100 transition-opacity z-20 flex items-center justify-center shadow-md select-none touch-none"
                        onPointerDown={(e) => handlePointerDown(e, 'right')}
                        style={{ touchAction: 'none' }}
                    >
                        <div className="w-0.5 h-5 bg-t2-surface rounded-full" />
                    </div>
                    <div
                        className="absolute -left-2 top-1/2 -translate-y-1/2 w-4 h-10 bg-t2-accent rounded-full cursor-ew-resize opacity-100 transition-opacity z-20 flex items-center justify-center shadow-md select-none touch-none"
                        onPointerDown={(e) => handlePointerDown(e, 'left')}
                        style={{ touchAction: 'none' }}
                    >
                        <div className="w-0.5 h-5 bg-t2-surface rounded-full" />
                    </div>
                </>
            )}
        </NodeViewWrapper>
    );
};

export const ResizableImage = Image.extend({
    name: 'image',

    addAttributes() {
        return {
            ...this.parent?.(),
            src: {
                default: null,
                parseHTML: element => sanitizeImageSrc(element.getAttribute('src')),
                renderHTML: attributes => {
                    const safeSrc = sanitizeImageSrc(attributes.src);
                    if (!safeSrc) return {};
                    return { src: safeSrc };
                },
            },
            width: {
                default: null,
                parseHTML: element => sanitizeDimension(element.getAttribute('width')),
                renderHTML: attributes => {
                    const safeWidth = sanitizeDimension(attributes.width);
                    if (safeWidth === null) return {};
                    return { width: safeWidth };
                },
            },
            height: {
                default: null,
                parseHTML: element => sanitizeDimension(element.getAttribute('height')),
                renderHTML: attributes => {
                    const safeHeight = sanitizeDimension(attributes.height);
                    if (safeHeight === null) return {};
                    return { height: safeHeight };
                },
            },
            style: {
                default: null,
                parseHTML: () => null,
                renderHTML: () => ({}),
            },
            // Encrypted note asset (see lib/noteImageAssets). Present on images stored in the note.
            // Only UUIDs are accepted: the id ends up in a request path.
            assetId: { default: null, parseHTML: el => { const v = el.getAttribute('data-asset-id'); return v && SAFE_UUID_RE.test(v) ? v : null; }, renderHTML: a => (a.assetId ? { 'data-asset-id': a.assetId } : {}) },
            bek: { default: null, parseHTML: el => el.getAttribute('data-bek'), renderHTML: a => (a.bek ? { 'data-bek': a.bek } : {}) },
            iv: { default: null, parseHTML: el => el.getAttribute('data-iv'), renderHTML: a => (a.iv ? { 'data-iv': a.iv } : {}) },
            mimeType: { default: null, parseHTML: el => el.getAttribute('data-mime'), renderHTML: a => (a.mimeType ? { 'data-mime': a.mimeType } : {}) },
        };
    },

    addNodeView() {
        return ReactNodeViewRenderer(ImageNodeView);
    },
});
