"use client";

import { useEffect, useRef, useState, useCallback } from 'react';
import { CanvasElement, ImageElement, TextWidgetElement, isImageElement, isTextWidget } from '@/types/canvas';
import { CanvasImageWidget } from './CanvasImageWidget';
import { PageEdgeHatch } from './PageEdgeHatch';
import { snapToPage, resolveSnappedLeft, type SnapEdge } from '@/lib/canvasSnap';
import { X, GripVertical, MoveUp, MoveDown, Move, AlignJustify, Anchor, Trash2 } from 'lucide-react';
import { ElementMenu, ElementMenuItem, ElementMenuSeparator } from './ElementMenu';
import { insertImageInline, insertTextInline } from './inlineElement';

interface CanvasElementProps {
    element: CanvasElement;
    isMobile: boolean;
    userId: string;
    privateKey: CryptoKey | null;
    onBind: (id: string, rect: DOMRect | null) => void;
    onRequestRebind: (id: string, rect: DOMRect | null) => void;
    onMove: (id: string, offsetX: number, offsetY: number) => void;
    onUpdate: (id: string, updates: Partial<CanvasElement>) => void;
    onRemove: (id: string) => void;
    imageBlobCache: React.MutableRefObject<Map<string, string>>;
    isBindingMode: boolean;
    isLinkingMode?: boolean;
    setHoveredElementId?: (id: string | null) => void;
    showAnchorLine: boolean;
}

// ─── SVG anchor line ──────────────────────────────────────────────────────────
// Start point: LEFT edge of anchor block + indent, so the line reads "this paragraph →"
// Element: left-center of image.
// We use ar.left (not ar.right) because paragraphs span the full container width,
// making ar.right ~920px off the visible text.

function AnchorLine({ anchorBlockId, elementRef, isDragging, posTop, posLeft }: {
    anchorBlockId: string;
    elementRef: React.RefObject<HTMLDivElement | null>;
    isDragging?: boolean;
    posTop?: number | null;
    posLeft?: number | null;
}) {
    const [pathData, setPathData] = useState<{ d: string; sx: number; sy: number } | null>(null);
    const [isHovered, setIsHovered] = useState(false);
    const rafRef = useRef<number | null>(null);

    const compute = useCallback(() => {
        // Query both inline anchors and full blocks
        const anchor = document.querySelector<HTMLElement>(`[data-anchor-id="${anchorBlockId}"], [data-block-id="${anchorBlockId}"]`);
        const el = elementRef.current;
        if (!anchor || !el) { setPathData(null); return; }

        let sx = 0;
        let sy = 0;

        // If it's an inline anchor node, just use its bounding box directly
        if (anchor.hasAttribute('data-anchor-id')) {
            const ar = anchor.getBoundingClientRect();
            sx = ar.right + 4;
            sy = ar.top + (ar.height / 2);
        } else {
            // It's a block paragraph. Extract bounding boxes using a Range.
            let foundRect = false;

            // Helper to find the last text node with visible content
            const getLastTextNode = (node: Node): Text | null => {
                if (node.nodeType === Node.TEXT_NODE && node.nodeValue && node.nodeValue.trim().length > 0) {
                    return node as Text;
                }
                for (let i = node.childNodes.length - 1; i >= 0; i--) {
                    const result = getLastTextNode(node.childNodes[i]);
                    if (result) return result;
                }
                return null;
            };

            const lastTextNode = getLastTextNode(anchor);

            if (lastTextNode) {
                try {
                    const range = document.createRange();
                    range.selectNodeContents(lastTextNode);
                    const rects = range.getClientRects();
                    if (rects.length > 0) {
                        const lastRect = rects[rects.length - 1];
                        sx = lastRect.right + 4; // Point exactly to the end of the last word
                        sy = lastRect.top + (lastRect.height / 2);
                        foundRect = true;
                    }
                } catch {
                    // ignore errors
                }
            }

            if (!foundRect) {
                const ar = anchor.getBoundingClientRect();
                sx = ar.right + 4; // Fallback to right edge of block
                sy = ar.top + (ar.height / 2);
            }
        }

        const er = el.getBoundingClientRect();

        // ex/ey: element side (end)
        const ex = er.left;
        const ey = er.top + er.height / 2;

        const midX = (sx + ex) / 2;
        const d = `M ${sx} ${sy} C ${midX} ${sy}, ${midX} ${ey}, ${ex} ${ey}`;
        setPathData((prev) => (prev && prev.d === d && prev.sx === sx && prev.sy === sy ? prev : { d, sx, sy }));
    }, [anchorBlockId, elementRef]);

    const scheduleCompute = useCallback(() => {
        if (rafRef.current !== null) return;
        rafRef.current = requestAnimationFrame(() => {
            rafRef.current = null;
            compute();
        });
    }, [compute]);

    useEffect(() => {
        compute();

        const el = elementRef.current;
        const shell = el?.closest<HTMLElement>('.canvas-shell') ?? null;
        const anchor = document.querySelector<HTMLElement>(`[data-anchor-id="${anchorBlockId}"], [data-block-id="${anchorBlockId}"]`);
        const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleCompute) : null;
        if (ro) {
            if (el) ro.observe(el);
            if (shell) ro.observe(shell);
            if (anchor) ro.observe(anchor);
        }

        window.addEventListener('resize', scheduleCompute, { passive: true });
        window.addEventListener('scroll', scheduleCompute, { capture: true, passive: true });
        if (isDragging) window.addEventListener('mousemove', scheduleCompute, { passive: true });

        return () => {
            if (rafRef.current !== null) {
                cancelAnimationFrame(rafRef.current);
                rafRef.current = null;
            }
            ro?.disconnect();
            window.removeEventListener('resize', scheduleCompute);
            window.removeEventListener('scroll', scheduleCompute, { capture: true });
            if (isDragging) window.removeEventListener('mousemove', scheduleCompute);
        };
    }, [compute, scheduleCompute, anchorBlockId, elementRef, isDragging, posTop, posLeft]);

    if (!pathData) return null;
    return (
        <svg className="fixed inset-0 pointer-events-none"
            style={{ zIndex: 9998, width: '100vw', height: '100vh', top: 0, left: 0 }}>
            <defs>
                <linearGradient id="magicAnchorGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="var(--t2-accent)" stopOpacity="0.5" />
                    <stop offset="100%" stopColor="var(--t2-accent)" stopOpacity="0.2" />
                </linearGradient>
            </defs>

            {/* Invisible Hitbox for Hover */}
            <path
                d={pathData.d}
                className="pointer-events-auto cursor-pointer"
                fill="none"
                stroke="transparent"
                strokeWidth="24"
                strokeLinecap="round"
                onMouseEnter={() => setIsHovered(true)}
                onMouseLeave={() => setIsHovered(false)}
            />

            {/* Outer Glow Path */}
            <path d={pathData.d} fill="none" stroke="var(--t2-accent)" strokeWidth="3" strokeLinecap="round" opacity={isHovered ? 0.4 : 0.15} style={{ transition: 'opacity 0.2s' }} />
            {/* Main Decorative Path */}
            <path d={pathData.d} fill="none" stroke="url(#magicAnchorGradient)"
                strokeWidth="1.5" strokeLinecap="round" strokeDasharray="5 4" opacity={isHovered ? 1 : 0.7} style={{ transition: 'opacity 0.2s' }} />

            {/* Start Dot (Anchor side) - Appears only on hover */}
            <circle cx={pathData.sx} cy={pathData.sy} r="3" fill="var(--t2-accent)" opacity={isHovered ? 1 : 0} style={{ transition: 'opacity 0.2s, transform 0.2s', transformOrigin: `${pathData.sx}px ${pathData.sy}px`, transform: isHovered ? 'scale(1.2)' : 'scale(0.8)' }} />

            {/* Pulsing ring on hover */}
            {isHovered && (
                <circle cx={pathData.sx} cy={pathData.sy} r="4" fill="none" stroke="var(--t2-accent)" strokeWidth="1.5" className="animate-ping" style={{ transformOrigin: `${pathData.sx}px ${pathData.sy}px` }} />
            )}
        </svg>
    );
}

// ─── Snapping helpers ─────────────────────────────────────────────────────────

/** Rotation snaps to 15° steps within 3°. With Shift it is exact to 1°. */
export function snapAngle(raw: number, exact: boolean): number {
    if (exact) return Math.round(raw);
    const nearest = Math.round(raw / 15) * 15;
    return Math.abs(nearest - raw) <= 3 ? nearest : raw;
}

/** Smallest shift (within threshold px) that puts one of our edges/centres on one of theirs. */
export function nearestAlignDelta(ours: number[], theirs: number[], threshold = 6): number {
    let best: number | null = null;
    for (const a of ours) {
        for (const b of theirs) {
            const d = b - a;
            if (Math.abs(d) <= threshold && (best === null || Math.abs(d) < Math.abs(best))) best = d;
        }
    }
    return best ?? 0;
}

// ─── Context menu ─────────────────────────────────────────────────────────────

function ContextMenu({ x, y, mode, canInline, onSetMode, onChangeAnchor, onMoveLayer, onRemove, onClose }: {
    x: number; y: number;
    mode: 'free' | 'inline';
    /** False where switching to inline is not possible (images without their own key). */
    canInline: boolean;
    onSetMode: (mode: 'free' | 'inline') => void;
    onChangeAnchor: () => void;
    onMoveLayer: (dir: 'front' | 'back') => void;
    onRemove: () => void; onClose: () => void;
}) {
    return (
        <ElementMenu x={x} y={y} minWidth={210} onClose={onClose}>
            <ElementMenuItem icon={<Move size={14} />} label="Frei schweben" active={mode === 'free'}
                onSelect={() => { onSetMode('free'); onClose(); }} />
            <ElementMenuItem icon={<AlignJustify size={14} />} label="Inline einfügen" active={mode === 'inline'} disabled={!canInline}
                title={canInline ? undefined : 'Dieses Bild hat keinen eigenen Schlüssel und kann nicht inline eingefügt werden'}
                onSelect={() => { onSetMode('inline'); onClose(); }} />
            <ElementMenuSeparator />
            <ElementMenuItem icon={<Anchor size={14} />} label="Anker setzen …"
                onSelect={() => { onChangeAnchor(); onClose(); }} />
            <ElementMenuSeparator />
            <ElementMenuItem icon={<MoveUp size={14} />} label="In den Vordergrund"
                onSelect={() => { onMoveLayer('front'); onClose(); }} />
            <ElementMenuItem icon={<MoveDown size={14} />} label="In den Hintergrund"
                onSelect={() => { onMoveLayer('back'); onClose(); }} />
            <ElementMenuSeparator />
            <ElementMenuItem icon={<Trash2 size={14} />} label="Entfernen" danger
                onSelect={() => { onRemove(); onClose(); }} />
        </ElementMenu>
    );
}

// ─── Text widget ──────────────────────────────────────────────────────────────

// ─── Text widget ──────────────────────────────────────────────────────────────

function TextWidget({ element, onUpdate }: { element: TextWidgetElement; onUpdate: (id: string, updates: Partial<TextWidgetElement>) => void }) {
    const [isEditing, setIsEditing] = useState(false);
    const contentRef = useRef<HTMLDivElement>(null);

    const handleBlur = () => {
        setIsEditing(false);
        const newContent = contentRef.current?.innerText || '';
        if (newContent !== element.content) {
            onUpdate(element.id, { content: newContent });
        }
    };

    const colorMode = element.colorMode || 'inverse';
    
    const textStyle: React.CSSProperties = {
        maxWidth: 320,
        backgroundColor: 'transparent',
        padding: '8px 12px',
        fontSize: '14px',
        lineHeight: '1.6',
        outline: 'none',
        transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
        cursor: isEditing ? 'text' : 'default',
        borderRadius: '8px',
        boxSizing: 'border-box',
    };

    if (colorMode === 'inverse') {
        textStyle.color = 'white';
        textStyle.mixBlendMode = 'difference';
    } else if (colorMode === 'white') {
        textStyle.color = '#ffffff';
    } else {
        textStyle.color = '#000000';
    }

    return (
        <div className="relative group/text">
            {/* Color Controls Toolbar - shows on hover when not editing */}
            {!isEditing && (
                <div className="absolute -bottom-10 left-0 hidden group-hover/text:flex items-center gap-1.5 p-1 rounded-lg bg-gray-900/90 border border-white/10 backdrop-blur-md z-[1001] shadow-xl animate-in fade-in slide-in-from-top-2 duration-200">
                    <button 
                        onClick={() => onUpdate(element.id, { colorMode: 'black' })}
                        className={`w-6 h-6 rounded-md border border-white/20 transition-all hover:scale-110 ${colorMode === 'black' ? 'ring-2 ring-t2-accent ring-offset-1 ring-offset-gray-900' : ''}`}
                        style={{ background: '#000' }}
                        title="Black"
                    />
                    <button 
                        onClick={() => onUpdate(element.id, { colorMode: 'white' })}
                        className={`w-6 h-6 rounded-md border border-white/20 transition-all hover:scale-110 ${colorMode === 'white' ? 'ring-2 ring-t2-accent ring-offset-1 ring-offset-gray-900' : ''}`}
                        style={{ background: '#fff' }}
                        title="White"
                    />
                    <button 
                        onClick={() => onUpdate(element.id, { colorMode: 'inverse' })}
                        className={`w-6 h-6 rounded-md border border-white/20 transition-all hover:scale-110 flex items-center justify-center overflow-hidden group/inv ${colorMode === 'inverse' ? 'ring-2 ring-t2-accent ring-offset-1 ring-offset-gray-900' : ''}`}
                        title="Smart Inverse"
                    >
                        <div className="w-full h-full flex flex-col">
                            <div className="flex-1 bg-t2-surface" />
                            <div className="flex-1 bg-black" />
                        </div>
                    </button>
                </div>
            )}

            <div
                ref={contentRef}
                contentEditable
                suppressContentEditableWarning
                onFocus={() => setIsEditing(true)}
                onBlur={handleBlur}
                style={textStyle}
                className={`transition-all duration-200 ${isEditing ? 'ring-1 ring-t2-accent bg-t2-sub' : 'hover:ring-1 hover:ring-white/10'}`}
                onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                        e.currentTarget.blur();
                    }
                    // Prevent common editor shortcuts from bubbling if we want it minimal
                    if (e.ctrlKey && (e.key === 'b' || e.key === 'i')) {
                        e.preventDefault();
                    }
                }}
            >
                {element.content}
            </div>
        </div>
    );
}

// ─── Main ─────────────────────────────────────────────────────────────────────

export default function CanvasElementComponent({
    element, isMobile, userId, privateKey,
    onBind, onRequestRebind, onMove, onUpdate, onRemove,
    imageBlobCache, isBindingMode, isLinkingMode, setHoveredElementId, showAnchorLine,
}: CanvasElementProps) {
    const elRef = useRef<HTMLDivElement>(null);
    const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
    const [hovered, setHovered] = useState(false);
    const [isDragging, setIsDragging] = useState(false);
    // Page edges the element touches; hatched while dragging and on hover.
    const [dragEdges, setDragEdges] = useState<SnapEdge[] | null>(null);
    const [pageWidth, setPageWidth] = useState(0);
    const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);
    const [snappedAngle, setSnappedAngle] = useState<number | null>(null);
    const dragState = useRef<{ startX: number; startY: number; initOX: number; initOY: number } | null>(null);
    const resizeState = useRef<{ startX: number; initWidth: number } | null>(null);
    const rotateState = useRef<{ centerX: number; centerY: number; initRotation: number } | null>(null);
    const rafRef = useRef<number | null>(null);

    const rotation = isImageElement(element) ? ((element as ImageElement).rotation ?? 0) : 0;

    const isUnbound = !element.anchorBlockId || element.anchorBlockId === '__root__';

    // ── Position calculation ─────────────────────────────────────────────────
    // POSITIONING MODEL:
    //   offsetX = shell-relative horizontal (how many px from the shell's left edge)
    //   offsetY = anchor-relative vertical  (how many px below the anchor block's top)
    //
    // This way, the image ALWAYS stays at the same horizontal column, but moves
    // vertically whenever the anchor block moves (text added/removed above it).
    const computePosition = useCallback(() => {
        if (isMobile) { setPos({ top: 0, left: 0 }); return; }

        if (isUnbound) {
            const shell = elRef.current?.closest<HTMLElement>('.canvas-shell');
            if (!shell) return;
            const shellW = shell.getBoundingClientRect().width;
            const ownW = elRef.current?.offsetWidth ?? 0;
            const rawLeft = element.offsetX || shellW + 24;
            setPageWidth((w) => (w === shellW ? w : shellW));
            setPos({ top: element.offsetY || 40, left: resolveSnappedLeft(element.snapX, rawLeft, ownW, shellW) });
            return;
        }

        const anchor = document.querySelector<HTMLElement>(`[data-block-id="${element.anchorBlockId}"], [data-element-id="${element.anchorBlockId}"], [data-anchor-id="${element.anchorBlockId}"]`);
        const shell = elRef.current?.closest<HTMLElement>('.canvas-shell');
        if (!anchor || !shell) return;

        const ar = anchor.getBoundingClientRect();
        const sr = shell.getBoundingClientRect();

        const isAnchor = anchor.hasAttribute('data-anchor-id');

        let left, top;
        if (isAnchor) {
            // Anchor-relative: stick to the exact word position
            left = ar.left - sr.left + element.offsetX;
            top = ar.top - sr.top + element.offsetY;
        } else {
            // Block-relative: stick to the column (shell-relative X), track paragraph Y
            left = element.offsetX;
            top = ar.top - sr.top + element.offsetY;
        }

        // CRITICAL: If we are currently dragging, don't let position recomputes
        // snap the element back to its stored properties.
        if (dragState.current) return;

        // An element snapped to a page edge stays on it when the page width changes.
        left = resolveSnappedLeft(element.snapX, left, elRef.current?.offsetWidth ?? 0, sr.width);
        setPageWidth((w) => (w === sr.width ? w : sr.width));
        setPos(prev => (prev?.top === top && prev?.left === left) ? prev : { top, left });
    }, [element.anchorBlockId, element.offsetX, element.offsetY, element.snapX, isMobile, isUnbound]);

    const scheduleCompute = useCallback(() => {
        if (rafRef.current !== null) return;
        rafRef.current = requestAnimationFrame(() => {
            rafRef.current = null;
            computePosition();
        });
    }, [computePosition]);

    useEffect(() => {
        computePosition();

        const el = elRef.current;
        const shell = el?.closest<HTMLElement>('.canvas-shell') ?? null;
        const anchor = !isUnbound && element.anchorBlockId
            ? document.querySelector<HTMLElement>(`[data-block-id="${element.anchorBlockId}"], [data-element-id="${element.anchorBlockId}"], [data-anchor-id="${element.anchorBlockId}"]`)
            : null;

        const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleCompute) : null;
        if (ro) {
            if (shell) ro.observe(shell);
            if (el) ro.observe(el);
            if (anchor) ro.observe(anchor);
        }

        window.addEventListener('resize', scheduleCompute, { passive: true });
        window.addEventListener('scroll', scheduleCompute, { capture: true, passive: true });

        return () => {
            if (rafRef.current !== null) {
                cancelAnimationFrame(rafRef.current);
                rafRef.current = null;
            }
            ro?.disconnect();
            window.removeEventListener('resize', scheduleCompute);
            window.removeEventListener('scroll', scheduleCompute, { capture: true });
        };
    }, [computePosition, scheduleCompute, isUnbound, element.anchorBlockId]);

    // ── Drag ─────────────────────────────────────────────────────────────────
    // Uses CSS transform on the DOM directly during drag (no React state updates).
    // This bypasses React's render cycle for 60fps smooth movement and is robust
    // against parent re-renders (transform isn't part of React-controlled style).
    const onMouseDown = useCallback((e: React.MouseEvent) => {
        if (isMobile || isBindingMode || e.button !== 0) return;
        e.preventDefault();
        setIsDragging(true);
        dragState.current = { startX: e.clientX, startY: e.clientY, initOX: element.offsetX, initOY: element.offsetY };
        const startLeft = pos?.left ?? 0;
        const startTop = pos?.top ?? 0;
        const own = elRef.current;
        const shellW = own?.closest<HTMLElement>('.canvas-shell')?.getBoundingClientRect().width ?? 0;
        const ownW = own?.offsetWidth ?? 0;

        // Where the element would end up for a given pointer position: kept inside the page, pulled onto an edge.
        // Other floating elements: their edges and centres, measured once at the start of the drag.
        const ownStart = own?.getBoundingClientRect();
        const others = Array.from(document.querySelectorAll<HTMLElement>('[data-element-id]'))
            .filter((n) => n !== own && n.getAttribute('data-element-id') !== element.id)
            .map((n) => n.getBoundingClientRect());
        const alignTo = (left: number, top: number) => {
            if (!ownStart || others.length === 0) return { left, top };
            const vx = ownStart.left + (left - startLeft);
            const vy = ownStart.top + (top - startTop);
            const dx = nearestAlignDelta([vx, vx + ownStart.width / 2, vx + ownStart.width], others.flatMap((r) => [r.left, r.left + r.width / 2, r.right]));
            const dy = nearestAlignDelta([vy, vy + ownStart.height / 2, vy + ownStart.height], others.flatMap((r) => [r.top, r.top + r.height / 2, r.bottom]));
            return { left: left + dx, top: top + dy };
        };

        // Where the element would end up for a given pointer position: kept inside the page, pulled onto an edge,
        // and aligned with other elements.
        const target = (clientX: number, clientY: number) => {
            const rawLeft = startLeft + (clientX - dragState.current!.startX);
            const rawTop = startTop + (clientY - dragState.current!.startY);
            const page = shellW > 0 ? snapToPage(rawLeft, rawTop, ownW, shellW) : { left: rawLeft, top: rawTop, edges: [] as SnapEdge[] };
            const aligned = alignTo(page.left, page.top);
            return { ...page, left: aligned.left, top: aligned.top };
        };

        const onMv = (me: MouseEvent) => {
            if (!dragState.current || !elRef.current) return;
            const t = target(me.clientX, me.clientY);
            // Apply translate via DOM directly. Keep existing rotation in the transform string.
            elRef.current.style.transform = `translate(${t.left - startLeft}px, ${t.top - startTop}px) rotate(${rotation}deg)`;
            setDragEdges((prev) => (prev && prev.join() === t.edges.join() ? prev : t.edges));
        };
        const onUp = (me: MouseEvent) => {
            setIsDragging(false);
            if (!dragState.current || !elRef.current) return;
            // Clear the inline transform so React's style (which has rotate-only) takes over.
            elRef.current.style.transform = '';
            const t = target(me.clientX, me.clientY);
            const snapX = t.edges.includes('left') ? 'left' : t.edges.includes('right') ? 'right' : undefined;
            onUpdate(element.id, {
                offsetX: dragState.current.initOX + (t.left - startLeft),
                offsetY: dragState.current.initOY + (t.top - startTop),
                snapX,
            } as Partial<CanvasElement>);
            dragState.current = null;
            setDragEdges(null);
            window.removeEventListener('mousemove', onMv);
            window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMv);
        window.addEventListener('mouseup', onUp);
    }, [element.id, element.offsetX, element.offsetY, isMobile, isBindingMode, onUpdate, pos, rotation]);

    // ── Rotate ───────────────────────────────────────────────────────────────
    const onRotateMouseDown = useCallback((e: React.MouseEvent) => {
        if (isMobile || !isImageElement(element) || !elRef.current) return;
        e.preventDefault();
        e.stopPropagation();
        const rect = elRef.current.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        const initRotation = (element as ImageElement).rotation ?? 0;
        rotateState.current = { centerX, centerY, initRotation };

        // Compute the angle the mouse currently makes relative to the center.
        // Use this as the "zero" so dragging produces an immediate angle delta.
        const startAngle = Math.atan2(e.clientY - centerY, e.clientX - centerX) * 180 / Math.PI;

        const onMv = (me: MouseEvent) => {
            if (!rotateState.current || !elRef.current) return;
            const angle = Math.atan2(me.clientY - rotateState.current.centerY, me.clientX - rotateState.current.centerX) * 180 / Math.PI;
            const newRotation = snapAngle(rotateState.current.initRotation + (angle - startAngle), me.shiftKey);
            elRef.current.style.transform = `rotate(${newRotation}deg)`;
            let norm = ((newRotation % 360) + 360) % 360;
            if (norm > 180) norm -= 360;
            const isSnapped = !me.shiftKey && Number.isInteger(newRotation) && ((Math.round(norm) % 15) + 15) % 15 === 0;
            setSnappedAngle((prev) => {
                const next = isSnapped ? Math.round(norm) : null;
                return prev === next ? prev : next;
            });
        };
        const onUp = (me: MouseEvent) => {
            if (!rotateState.current || !elRef.current) return;
            const angle = Math.atan2(me.clientY - rotateState.current.centerY, me.clientX - rotateState.current.centerX) * 180 / Math.PI;
            const newRotation = snapAngle(rotateState.current.initRotation + (angle - startAngle), me.shiftKey);
            // Normalize to (-180, 180]
            let normalized = ((newRotation % 360) + 360) % 360;
            if (normalized > 180) normalized -= 360;
            elRef.current.style.transform = '';
            onUpdate(element.id, { rotation: normalized } as Partial<CanvasElement>);
            rotateState.current = null;
            setSnappedAngle(null);
            window.removeEventListener('mousemove', onMv);
            window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMv);
        window.addEventListener('mouseup', onUp);
    }, [element, isMobile, onUpdate]);

    const onResizeMouseDown = useCallback((e: React.MouseEvent) => {
        if (isMobile || !isImageElement(element)) return;
        e.preventDefault();
        e.stopPropagation();
        const initWidth = (element as ImageElement).width ?? elRef.current?.getBoundingClientRect().width ?? 300;
        resizeState.current = { startX: e.clientX, initWidth };

        const onMv = (me: MouseEvent) => {
            if (!resizeState.current) return;
            const dx = me.clientX - resizeState.current.startX;
            const newWidth = Math.max(80, resizeState.current.initWidth + dx);
            if (elRef.current) {
                (elRef.current.querySelector('img') as HTMLImageElement | null)?.style.setProperty('width', `${newWidth}px`);
            }
        };
        const onUp = (me: MouseEvent) => {
            if (!resizeState.current) return;
            const dx = me.clientX - resizeState.current.startX;
            const newWidth = Math.max(80, resizeState.current.initWidth + dx);
            onUpdate(element.id, { width: newWidth });
            resizeState.current = null;
            window.removeEventListener('mousemove', onMv);
            window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMv);
        window.addEventListener('mouseup', onUp);
    }, [element, isMobile, onUpdate]);

    const onContextMenu = useCallback((e: React.MouseEvent) => {
        if (isMobile) return;
        e.preventDefault(); e.stopPropagation();
        setCtxMenu({ x: e.clientX, y: e.clientY });
    }, [isMobile]);

    const desktopStyle: React.CSSProperties = pos !== null
        ? {
            position: 'absolute',
            top: pos.top,
            left: pos.left,
            pointerEvents: 'auto',
            cursor: (isBindingMode || isLinkingMode) ? 'crosshair' : 'grab',
            userSelect: 'none',
            zIndex: element.zIndex ?? 1,
            transform: rotation ? `rotate(${rotation}deg)` : undefined,
            transformOrigin: 'center center',
            willChange: 'transform',
        }
        : { position: 'absolute', top: 0, left: 0, pointerEvents: 'none', opacity: 0 };
    const mobileStyle: React.CSSProperties = { display: 'block', position: 'static', width: '100%', margin: '8px 0', pointerEvents: 'auto' };
    const bindingStyle: React.CSSProperties = isBindingMode
        ? { outline: '2px solid var(--t2-accent)', outlineOffset: 3, animation: 'canvasPulse 1.2s ease-in-out infinite', borderRadius: 8 }
        : {};

    const showLine = !isMobile && !isUnbound && (showAnchorLine || hovered) && !!element.anchorBlockId;

    return (
        <>
            {showLine && (
                <AnchorLine
                    anchorBlockId={element.anchorBlockId}
                    elementRef={elRef}
                    isDragging={isDragging}
                    posTop={pos?.top}
                    posLeft={pos?.left}
                />
            )}
            {!isMobile && pos !== null && isImageElement(element) && (
                <PageEdgeHatch
                    edges={(dragEdges !== null || hovered) ? (dragEdges ?? (element.snapX ? [element.snapX] : [])) : []}
                    left={pos.left}
                    top={pos.top}
                    width={elRef.current?.offsetWidth ?? 0}
                    height={elRef.current?.offsetHeight ?? 0}
                    pageWidth={pageWidth}
                />
            )}
            {ctxMenu && (
                <ContextMenu x={ctxMenu.x} y={ctxMenu.y}
                    mode="free"
                    canInline={isTextWidget(element) || (isImageElement(element) && !!element.bek)}
                    onSetMode={(mode) => {
                        // Only remove the floating copy once it is really in the note.
                        if (mode !== 'inline') return;
                        if (isTextWidget(element)) {
                            if (insertTextInline(element.anchorBlockId, element.content)) onRemove(element.id);
                        } else if (isImageElement(element) && element.bek) {
                            const ok = insertImageInline(element.anchorBlockId, {
                                assetId: element.blobId, bek: element.bek, iv: element.iv,
                                mimeType: element.mimeType, width: element.width,
                            });
                            if (ok) onRemove(element.id);
                        }
                    }}
                    onChangeAnchor={() => { const rect = elRef.current?.getBoundingClientRect() ?? null; onRequestRebind(element.id, rect); }}
                    onMoveLayer={(dir) => {
                        const currentZ = element.zIndex ?? 1;
                        onUpdate(element.id, { zIndex: dir === 'front' ? currentZ + 1 : Math.max(0, currentZ - 1) });
                    }}
                    onRemove={() => onRemove(element.id)}
                    onClose={() => setCtxMenu(null)} />
            )}
            <div ref={elRef} className="canvas-element group"
                data-element-id={element.id}
                style={{ ...(isMobile ? mobileStyle : desktopStyle), ...bindingStyle }}
                onMouseDown={!isMobile && !isBindingMode && !isLinkingMode ? onMouseDown : undefined}
                onMouseEnter={() => {
                    setHovered(true);
                    setHoveredElementId?.(element.id);
                }}
                onMouseLeave={() => {
                    setHovered(false);
                    setHoveredElementId?.(null);
                }}
                onContextMenu={onContextMenu}
                onClick={(isBindingMode || isLinkingMode) ? (e) => {
                    e.stopPropagation();
                    onBind(element.id, elRef.current?.getBoundingClientRect() ?? null);
                } : undefined}
            >
                {!isMobile && pos !== null && !isBindingMode && (
                    <div className="absolute -top-7 left-0 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity
            bg-t2-surface rounded-lg px-1.5 py-0.5 shadow-[0_0_0_1px_var(--t2-line)] z-10 whitespace-nowrap">
                        <GripVertical size={12} className="text-t2-ink-3 " />
                        <span className="text-xs text-t2-ink-3 select-none">{isImageElement(element) ? 'Image' : 'Text'}</span>
                        {isUnbound && <span className="text-xs text-t2-ink-3 ml-1">· unbound</span>}
                        <button className="ml-1 text-t2-ink-3 hover:text-t2-now transition-colors"
                            onMouseDown={(e) => { e.stopPropagation(); onRemove(element.id); }}>
                            <X size={12} />
                        </button>
                    </div>
                )}
                {isImageElement(element) && <CanvasImageWidget element={element} privateKey={privateKey} imageBlobCache={imageBlobCache} />}
                {isTextWidget(element) && <TextWidget element={element} onUpdate={onUpdate} />}
                {/* Resize handle for images — only shown on hover, desktop */}
                {!isMobile && isImageElement(element) && pos !== null && !isBindingMode && (
                    <div
                        className="absolute bottom-0 right-0 w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity cursor-se-resize z-20"
                        onMouseDown={onResizeMouseDown}
                        style={{ background: 'linear-gradient(135deg, transparent 50%, var(--t2-accent) 50%)', borderRadius: '0 0 4px 0' }}
                        title="Resize"
                    />
                )}
                {/* Rotate handle for images — small circle above the top-center, on hover */}
                {!isMobile && isImageElement(element) && pos !== null && !isBindingMode && (
                    <div
                        className="absolute -top-7 left-1/2 -translate-x-1/2 w-5 h-5 opacity-0 group-hover:opacity-100 transition-opacity cursor-grab active:cursor-grabbing z-20 flex items-center justify-center"
                        onMouseDown={onRotateMouseDown}
                        title="Rotate"
                        style={{ background: 'var(--t2-accent)', borderRadius: '50%', boxShadow: '0 2px 6px rgba(0,0,0,0.25)' }}
                    >
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="var(--t2-accent-ink)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="23 4 23 10 17 10" />
                            <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                        </svg>
                    </div>
                )}
                {!isMobile && isImageElement(element) && snappedAngle !== null && (
                    <div
                        className="pointer-events-none absolute left-1/2 z-30"
                        style={{ top: -52, transform: `translateX(-50%) rotate(${-snappedAngle}deg)` }}
                    >
                        <div
                            key={snappedAngle}
                            className="rounded-md bg-t2-ink px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-t2-bg shadow-sm animate-in fade-in duration-100"
                        >
                            {snappedAngle}°
                        </div>
                    </div>
                )}
            </div>
        </>
    );
}
