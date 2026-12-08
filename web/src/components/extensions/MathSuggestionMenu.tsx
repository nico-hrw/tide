'use client';

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import katex from 'katex';
import { DT } from '@/lib/designTokens';
import type { MathSnippet } from '@/lib/mathAssistant';

export interface MathSuggestionMenuProps {
    items: readonly MathSnippet[];
    selectedIndex: number;
    anchorRect: DOMRect | null;
    onSelect: (item: MathSnippet) => void;
}

const previewCache = new Map<string, string>();

function renderSnippetPreview(latex: string): string {
    const cached = previewCache.get(latex);
    if (cached !== undefined) return cached;
    let html: string;
    try {
        html = katex.renderToString(latex, { throwOnError: false });
    } catch {
        html = latex;
    }
    previewCache.set(latex, html);
    return html;
}

/**
 * Floating autocomplete popup for LaTeX commands and colloquial German/English aliases.
 * Rendered in a portal with `data-math-interactive="true"` so ProseMirror never intercepts clicks.
 */
export function MathSuggestionMenu({
    items,
    selectedIndex,
    anchorRect,
    onSelect,
}: MathSuggestionMenuProps) {
    const selectedRowRef = useRef<HTMLButtonElement | null>(null);

    useEffect(() => {
        selectedRowRef.current?.scrollIntoView({ block: 'nearest' });
    }, [selectedIndex, items]);

    if (items.length === 0 || !anchorRect || typeof document === 'undefined') {
        return null;
    }

    const menuWidth = Math.min(340, Math.max(240, window.innerWidth - 24));
    const maxMenuHeight = 296;
    const spaceBelow = window.innerHeight - anchorRect.bottom - 12;
    const placeAbove = spaceBelow < 180 && anchorRect.top > spaceBelow;

    const left = Math.max(12, Math.min(anchorRect.left, window.innerWidth - menuWidth - 12));
    const top = placeAbove
        ? Math.max(12, anchorRect.top - Math.min(maxMenuHeight, items.length * 42 + 40) - 6)
        : Math.min(window.innerHeight - 12, anchorRect.bottom + 6);

    return createPortal(
        <div
            data-math-interactive="true"
            role="listbox"
            aria-label="Mathe-Vorschläge"
            style={{
                position: 'fixed',
                left,
                top,
                width: menuWidth,
                maxHeight: maxMenuHeight,
                zIndex: 9999,
                boxShadow: DT.shadowE2,
            }}
            className="flex flex-col bg-t2-surface border border-t2-line rounded-xl overflow-hidden backdrop-blur-md text-[13px] text-t2-ink select-none"
        >
            <div className="flex-1 overflow-y-auto p-1 divide-y divide-t2-line-soft">
                {items.map((item, index) => {
                    const isSelected = index === selectedIndex;
                    return (
                        <button
                            key={item.id}
                            ref={isSelected ? selectedRowRef : undefined}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => onSelect(item)}
                            className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 text-left rounded-lg transition-colors ${
                                isSelected ? 'bg-t2-hover' : 'hover:bg-t2-hover'
                            }`}
                        >
                            <span
                                className="shrink-0 min-w-[38px] h-7 px-1.5 flex items-center justify-center rounded-md bg-t2-sub text-t2-ink text-xs"
                                dangerouslySetInnerHTML={{ __html: renderSnippetPreview(item.latexPreview) }}
                            />
                            <span className="flex-1 min-w-0">
                                <span className="block font-medium text-t2-ink truncate">
                                    {item.label}
                                </span>
                                <span className="block font-mono text-[11px] text-t2-ink-2 truncate">
                                    {item.command}
                                </span>
                            </span>
                            <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-t2-sub text-t2-ink-3 border border-t2-line-soft">
                                {item.category}
                            </span>
                        </button>
                    );
                })}
            </div>
            <div className="px-2.5 py-1 border-t border-t2-line-soft bg-t2-sub text-[10px] text-t2-ink-3 flex items-center justify-between shrink-0">
                <span>Enter/Tab einfügen · Tab nächstes Feld</span>
                <span>Esc schließen</span>
            </div>
        </div>,
        document.body,
    );
}

export default MathSuggestionMenu;
