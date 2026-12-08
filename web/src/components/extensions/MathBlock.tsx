import { Node, mergeAttributes, InputRule } from '@tiptap/core';
import { ReactNodeViewRenderer, NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
    applyMathSnippet,
    extractMathQuery,
    filterMathSnippets,
    navigateMathCursor,
    type MathSnippet,
} from '@/lib/mathAssistant';
import { MathSuggestionMenu } from './MathSuggestionMenu';

const SKIP_TEXTBLOCKS = new Set(['codeBlock', 'mathBlock', 'variablesBlock']);

export interface InlineMathPendingEdit {
    pos: number;
    side: 'start' | 'end';
    seq: number;
}

export interface InlineMathStorage {
    pendingEdit: InlineMathPendingEdit | null;
    seq: number;
    listeners: Set<() => void>;
    requestEdit: (pos: number, side: 'start' | 'end') => void;
}

const inlineMathStorageMap = new WeakMap<object, InlineMathStorage>();

function getInlineMathStorage(editor: object): InlineMathStorage {
    let entry = inlineMathStorageMap.get(editor);
    if (!entry) {
        entry = {
            pendingEdit: null,
            seq: 0,
            listeners: new Set(),
            requestEdit(pos, side) {
                entry!.seq += 1;
                entry!.pendingEdit = { pos, side, seq: entry!.seq };
                entry!.listeners.forEach((fn) => fn());
            },
        };
        inlineMathStorageMap.set(editor, entry);
    }
    return entry;
}

function renderKatexHtml(code: string, displayMode: boolean): string {
    try {
        return katex.renderToString(code || ' ', { displayMode, throwOnError: false });
    } catch (e) {
        const safeMsg = String(e)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
        return `<span class="text-t2-danger">${safeMsg}</span>`;
    }
}

interface UseMathAssistantOptions {
    code: string;
    active: boolean;
    multiline: boolean;
    onChangeCode: (nextCode: string) => void;
    onExit?: (side: 'left' | 'right') => void;
    onUpgradeToBlock?: () => void;
    onRevertToLiteralDollar?: () => void;
    onDeleteNode?: () => void;
}

function useMathAssistantInput<T extends HTMLInputElement | HTMLTextAreaElement>({
    code,
    active,
    multiline,
    onChangeCode,
    onExit,
    onUpgradeToBlock,
    onRevertToLiteralDollar,
    onDeleteNode,
}: UseMathAssistantOptions) {
    const inputRef = useRef<T | null>(null);
    const [draft, setDraft] = useState(code);
    const [cursor, setCursor] = useState(code.length);
    const [selectedIndex, setSelectedIndex] = useState(0);
    const [dismissedKey, setDismissedKey] = useState<string | null>(null);
    const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);
    const pendingCursorRef = useRef<number | null>(null);

    useEffect(() => {
        setDraft(code);
    }, [code]);

    useLayoutEffect(() => {
        if (!active || pendingCursorRef.current === null || !inputRef.current) return;
        const pos = Math.max(0, Math.min(pendingCursorRef.current, inputRef.current.value.length));
        inputRef.current.setSelectionRange(pos, pos);
        setCursor(pos);
        setAnchorRect(inputRef.current.getBoundingClientRect());
        pendingCursorRef.current = null;
    }, [draft, active]);

    const queryMatch = useMemo(() => (active ? extractMathQuery(draft, cursor) : null), [active, draft, cursor]);
    const queryKey = queryMatch ? `${queryMatch.start}:${queryMatch.hasBackslash ? '\\' : ''}${queryMatch.query}` : null;
    const isDismissed = queryKey !== null && dismissedKey === queryKey;
    const suggestions = useMemo(
        () => (queryMatch && !isDismissed ? filterMathSnippets(queryMatch.query, queryMatch.hasBackslash) : []),
        [queryMatch, isDismissed],
    );
    const safeSelectedIndex = suggestions.length > 0 ? Math.min(selectedIndex, suggestions.length - 1) : 0;

    const syncCursorAndRect = useCallback(() => {
        const el = inputRef.current;
        if (!el) return;
        setCursor(el.selectionStart ?? el.value.length);
        setAnchorRect(el.getBoundingClientRect());
    }, []);

    const handleChange = useCallback((nextValue: string, nextCursor: number) => {
        setDraft(nextValue);
        setCursor(nextCursor);
        setSelectedIndex(0);
        setDismissedKey(null);
        onChangeCode(nextValue);
        if (inputRef.current) {
            setAnchorRect(inputRef.current.getBoundingClientRect());
        }
    }, [onChangeCode]);

    const handleSelectSuggestion = useCallback((snippet: MathSnippet) => {
        if (!queryMatch) return;
        const result = applyMathSnippet(draft, queryMatch.start, queryMatch.end, snippet);
        pendingCursorRef.current = result.cursor;
        setDraft(result.code);
        setCursor(result.cursor);
        setSelectedIndex(0);
        setDismissedKey(null);
        onChangeCode(result.code);
        inputRef.current?.focus();
    }, [draft, onChangeCode, queryMatch]);

    const moveCaret = useCallback((pos: number) => {
        const el = inputRef.current;
        if (!el) return;
        el.setSelectionRange(pos, pos);
        setCursor(pos);
        setAnchorRect(el.getBoundingClientRect());
    }, []);

    const handleKeyDown = useCallback((e: React.KeyboardEvent<T>) => {
        const el = inputRef.current;
        if (!el) return;
        const selStart = el.selectionStart ?? draft.length;
        const selEnd = el.selectionEnd ?? selStart;

        if (suggestions.length > 0) {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIndex((prev) => (prev + 1) % suggestions.length);
                return;
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
                return;
            }
            if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault();
                handleSelectSuggestion(suggestions[safeSelectedIndex]);
                return;
            }
            if (e.key === 'Escape') {
                e.preventDefault();
                setDismissedKey(queryKey);
                return;
            }
        }

        if (e.key === 'Tab') {
            e.preventDefault();
            const nextPos = navigateMathCursor(draft, selStart, e.shiftKey ? 'prev' : 'next', 'tab');
            if (nextPos !== null) moveCaret(nextPos);
            else onExit?.(e.shiftKey ? 'left' : 'right');
            return;
        }

        if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && selStart === selEnd) {
            const dir = e.key === 'ArrowRight' ? 'next' : 'prev';
            const nextPos = navigateMathCursor(draft, selStart, dir, 'arrow');
            if (nextPos !== null) {
                e.preventDefault();
                moveCaret(nextPos);
            } else if (onExit) {
                e.preventDefault();
                onExit(dir === 'next' ? 'right' : 'left');
            }
            return;
        }

        if (!multiline) {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                onExit?.('right');
                return;
            }
            if (e.key === 'Escape') {
                e.preventDefault();
                onExit?.('right');
                return;
            }
            if (e.key === '$') {
                if (draft === '' && onUpgradeToBlock) {
                    e.preventDefault();
                    onUpgradeToBlock();
                    return;
                }
                const charBefore = selStart > 0 ? draft[selStart - 1] : '';
                if (charBefore !== '\\') {
                    e.preventDefault();
                    onExit?.('right');
                    return;
                }
            }
            if (e.key === ' ' && draft === '' && onRevertToLiteralDollar) {
                e.preventDefault();
                onRevertToLiteralDollar();
                return;
            }
            if (e.key === 'Backspace' && draft === '' && selStart === 0 && onDeleteNode) {
                e.preventDefault();
                onDeleteNode();
            }
        }
    }, [
        draft,
        handleSelectSuggestion,
        moveCaret,
        multiline,
        onDeleteNode,
        onExit,
        onRevertToLiteralDollar,
        onUpgradeToBlock,
        queryKey,
        safeSelectedIndex,
        suggestions,
    ]);

    return {
        inputRef,
        draft,
        suggestions,
        selectedIndex: safeSelectedIndex,
        anchorRect,
        pendingCursorRef,
        syncCursorAndRect,
        handleChange,
        handleSelectSuggestion,
        handleKeyDown,
    };
}

const MathNodeView = ({ node, updateAttributes, editor }: ReactNodeViewProps) => {
    const code = String(node.attrs.code ?? '');
    const editing = Boolean(node.attrs.editing);
    const {
        inputRef,
        draft,
        suggestions,
        selectedIndex,
        anchorRect,
        syncCursorAndRect,
        handleChange,
        handleSelectSuggestion,
        handleKeyDown,
    } = useMathAssistantInput<HTMLTextAreaElement>({
        code,
        active: editing,
        multiline: true,
        onChangeCode: (nextCode) => updateAttributes({ code: nextCode }),
    });

    return (
        <NodeViewWrapper
            className="math-block relative group my-4 rounded-xl border border-t2-line bg-t2-sub overflow-hidden"
            onMouseDown={(e: React.MouseEvent) => {
                if (editing) e.stopPropagation();
            }}
        >
            <div className="absolute top-2 right-2 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity z-10">
                <button
                    type="button"
                    data-math-interactive="true"
                    onClick={() => updateAttributes({ editing: !editing })}
                    className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider bg-t2-surface text-t2-ink border border-t2-line rounded-md shadow-sm hover:bg-t2-hover"
                >
                    {editing ? 'View' : 'Edit Equation'}
                </button>
            </div>
            {editing ? (
                <div data-math-interactive="true" className="p-4 bg-t2-sub font-mono text-sm text-t2-ink space-y-3">
                    <textarea
                        ref={inputRef}
                        autoFocus={editor.isEditable}
                        className="w-full bg-transparent outline-none resize-none text-t2-ink placeholder:text-t2-ink-3"
                        rows={Math.max(3, draft.split('\n').length + 1)}
                        value={draft}
                        onChange={(e) => handleChange(e.target.value, e.target.selectionStart ?? e.target.value.length)}
                        onSelect={syncCursorAndRect}
                        onFocus={syncCursorAndRect}
                        onKeyDown={handleKeyDown}
                        spellCheck={false}
                        placeholder="f(x) = \frac{1}{2} x^2"
                    />
                    {draft.trim() !== '' && (
                        <div className="pt-3 border-t border-t2-line-soft flex justify-center overflow-x-auto text-t2-ink">
                            <div
                                className="text-base"
                                dangerouslySetInnerHTML={{ __html: renderKatexHtml(draft, true) }}
                            />
                        </div>
                    )}
                    <MathSuggestionMenu
                        items={suggestions}
                        selectedIndex={selectedIndex}
                        anchorRect={anchorRect}
                        onSelect={handleSelectSuggestion}
                    />
                </div>
            ) : (
                <div className="p-6 flex justify-center bg-t2-surface min-h-[100px] items-center overflow-x-auto text-t2-ink">
                    <div
                        className="text-lg"
                        dangerouslySetInnerHTML={{ __html: renderKatexHtml(code, true) }}
                    />
                    {code.trim() === '' && (
                        <div className="text-t2-ink-3 italic text-sm absolute">Empty Equation</div>
                    )}
                </div>
            )}
        </NodeViewWrapper>
    );
};

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        mathBlock: {
            insertMath: () => ReturnType;
        };
    }
}

export const MathBlock = Node.create({
    name: 'mathBlock',
    group: 'block',
    atom: true,

    addAttributes() {
        return {
            code: { default: 'f_x(x,y) = A \\times \\frac{x}{y}' },
            editing: { default: true },
        };
    },

    parseHTML() {
        return [{ tag: 'math-block' }];
    },

    renderHTML({ HTMLAttributes }) {
        return ['math-block', mergeAttributes(HTMLAttributes)];
    },

    addNodeView() {
        return ReactNodeViewRenderer(MathNodeView, {
            stopEvent: ({ event }) => {
                const target = event.target as HTMLElement | null;
                return Boolean(target?.closest?.('[data-math-interactive="true"]'));
            },
        });
    },

    addCommands() {
        return {
            insertMath: () => ({ commands }) => {
                return commands.insertContent({ type: this.name });
            },
        };
    },

    addInputRules() {
        return [
            new InputRule({
                find: /(?:^|\n)\$\$\s*$/,
                handler: ({ range, chain }) => {
                    chain()
                        .deleteRange(range)
                        .insertContent({ type: this.name, attrs: { code: '', editing: true } })
                        .run();
                },
            }),
        ];
    },
});

// ----- Inline Math: $E=mc^2$ -----
const InlineMathView = ({ node, updateAttributes, editor, getPos }: ReactNodeViewProps) => {
    const code = String(node.attrs.code ?? '');
    const [editing, setEditing] = useState(false);

    const exitToEditor = useCallback((side: 'left' | 'right') => {
        setEditing(false);
        const pos = getPos();
        if (typeof pos !== 'number') return;
        const targetPos = side === 'left' ? pos : pos + node.nodeSize;
        const clamped = Math.max(0, Math.min(targetPos, editor.state.doc.content.size));
        editor.view.dispatch(
            editor.state.tr.setSelection(TextSelection.create(editor.state.doc, clamped)),
        );
        editor.view.focus();
    }, [editor, getPos, node.nodeSize]);

    const upgradeToBlock = useCallback(() => {
        setEditing(false);
        const pos = getPos();
        if (typeof pos !== 'number') return;
        editor
            .chain()
            .focus()
            .deleteRange({ from: pos, to: pos + node.nodeSize })
            .insertContentAt(pos, { type: 'mathBlock', attrs: { code: '', editing: true } })
            .run();
    }, [editor, getPos, node.nodeSize]);

    const revertToLiteralDollar = useCallback(() => {
        setEditing(false);
        const pos = getPos();
        if (typeof pos !== 'number') return;
        editor
            .chain()
            .focus()
            .deleteRange({ from: pos, to: pos + node.nodeSize })
            .insertContentAt(pos, '$ ')
            .run();
    }, [editor, getPos, node.nodeSize]);

    const deleteNode = useCallback(() => {
        setEditing(false);
        const pos = getPos();
        if (typeof pos !== 'number') return;
        editor
            .chain()
            .focus()
            .deleteRange({ from: pos, to: pos + node.nodeSize })
            .run();
    }, [editor, getPos, node.nodeSize]);

    const {
        inputRef,
        draft,
        suggestions,
        selectedIndex,
        anchorRect,
        pendingCursorRef,
        syncCursorAndRect,
        handleChange,
        handleSelectSuggestion,
        handleKeyDown,
    } = useMathAssistantInput<HTMLInputElement>({
        code,
        active: editing,
        multiline: false,
        onChangeCode: (nextCode) => updateAttributes({ code: nextCode }),
        onExit: exitToEditor,
        onUpgradeToBlock: upgradeToBlock,
        onRevertToLiteralDollar: revertToLiteralDollar,
        onDeleteNode: deleteNode,
    });

    useEffect(() => {
        const storage = getInlineMathStorage(editor);

        const checkPending = () => {
            const pending = storage.pendingEdit;
            const pos = getPos();
            if (!pending || typeof pos !== 'number' || pending.pos !== pos) return;
            storage.pendingEdit = null;
            pendingCursorRef.current = pending.side === 'start' ? 0 : code.length;
            setEditing(true);
        };

        checkPending();
        storage.listeners.add(checkPending);
        return () => {
            storage.listeners.delete(checkPending);
        };
    }, [code.length, editor, getPos, pendingCursorRef]);

    useEffect(() => {
        if (!editing) return;
        const el = inputRef.current;
        if (!el) return;
        el.focus();
        syncCursorAndRect();
    }, [editing, inputRef, syncCursorAndRect]);

    if (editing && editor.isEditable) {
        return (
            <NodeViewWrapper
                as="span"
                data-math-interactive="true"
                className="relative inline-flex items-center align-baseline mx-0.5 px-1.5 py-0.5 rounded-md bg-t2-sub border border-t2-accent/70 font-mono text-sm text-t2-ink"
            >
                {draft.trim() !== '' && (
                    <span
                        className="pointer-events-none absolute left-0 bottom-full mb-1 px-2 py-1 rounded-lg bg-t2-surface border border-t2-line text-xs text-t2-ink shadow-sm whitespace-nowrap z-20"
                        dangerouslySetInnerHTML={{ __html: renderKatexHtml(draft, false) }}
                    />
                )}
                <span className="text-t2-ink-3 select-none mr-0.5">$</span>
                <input
                    ref={inputRef}
                    type="text"
                    aria-label="Mathe-Formel bearbeiten"
                    className="bg-transparent outline-none font-mono text-sm text-t2-ink"
                    style={{ width: `${Math.max(4, draft.length + 1)}ch`, minWidth: '3ch', maxWidth: '320px' }}
                    value={draft}
                    onChange={(e) => handleChange(e.target.value, e.target.selectionStart ?? e.target.value.length)}
                    onSelect={syncCursorAndRect}
                    onFocus={syncCursorAndRect}
                    onBlur={() => {
                        if (draft.trim() === '') {
                            deleteNode();
                        } else {
                            setEditing(false);
                        }
                    }}
                    onKeyDown={handleKeyDown}
                    spellCheck={false}
                />
                <span className="text-t2-ink-3 select-none ml-0.5">$</span>
                <MathSuggestionMenu
                    items={suggestions}
                    selectedIndex={selectedIndex}
                    anchorRect={anchorRect}
                    onSelect={handleSelectSuggestion}
                />
            </NodeViewWrapper>
        );
    }

    return (
        <NodeViewWrapper
            as="span"
            className="inline-block align-baseline cursor-pointer rounded px-0.5 hover:bg-t2-hover transition-colors"
            onMouseDown={(e: React.MouseEvent) => {
                if (!editor.isEditable) return;
                e.preventDefault();
                e.stopPropagation();
                pendingCursorRef.current = code.length;
                setEditing(true);
            }}
        >
            <span dangerouslySetInnerHTML={{ __html: renderKatexHtml(code, false) }} />
        </NodeViewWrapper>
    );
};

const INLINE_MATH_INPUT_PLUGIN_KEY = new PluginKey('inlineMathDollarTrigger');

export const InlineMath = Node.create({
    name: 'inlineMath',
    group: 'inline',
    inline: true,
    atom: true,
    selectable: false,

    addAttributes() {
        return {
            code: { default: '' },
        };
    },

    parseHTML() {
        return [{ tag: 'inline-math' }];
    },

    renderHTML({ HTMLAttributes }) {
        return ['inline-math', mergeAttributes(HTMLAttributes)];
    },

    addNodeView() {
        return ReactNodeViewRenderer(InlineMathView, {
            stopEvent: ({ event }) => {
                const target = event.target as HTMLElement | null;
                return Boolean(target?.closest?.('[data-math-interactive="true"]'));
            },
        });
    },

    addKeyboardShortcuts() {
        return {
            ArrowRight: () => {
                if (!this.editor.isEditable) return false;
                const { selection } = this.editor.state;
                if (selection instanceof TextSelection && selection.empty) {
                    const after = selection.$from.nodeAfter;
                    if (after?.type.name === this.name) {
                        getInlineMathStorage(this.editor).requestEdit(selection.$from.pos, 'start');
                        return true;
                    }
                }
                return false;
            },
            ArrowLeft: () => {
                if (!this.editor.isEditable) return false;
                const { selection } = this.editor.state;
                if (selection instanceof TextSelection && selection.empty) {
                    const before = selection.$from.nodeBefore;
                    if (before?.type.name === this.name) {
                        getInlineMathStorage(this.editor).requestEdit(selection.$from.pos - before.nodeSize, 'end');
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
                        this.editor.view.dispatch(
                            this.editor.state.tr.delete(selection.$from.pos - before.nodeSize, selection.$from.pos),
                        );
                        return true;
                    }
                }
                return false;
            },
        };
    },

    addProseMirrorPlugins() {
        const nodeName = this.name;
        const editor = this.editor;

        return [
            new Plugin({
                key: INLINE_MATH_INPUT_PLUGIN_KEY,
                props: {
                    handleTextInput(view, from, to, text) {
                        if (text !== '$' || !editor.isEditable) return false;
                        const $from = view.state.doc.resolve(from);
                        if (SKIP_TEXTBLOCKS.has($from.parent.type.name)) return false;
                        const charBefore = from > $from.start() ? view.state.doc.textBetween(from - 1, from) : '';
                        if (charBefore === '\\') return false;

                        const nodeType = view.state.schema.nodes[nodeName];
                        if (!nodeType) return false;
                        view.dispatch(view.state.tr.replaceRangeWith(from, to, nodeType.create({ code: '' })));
                        getInlineMathStorage(editor).requestEdit(from, 'end');
                        return true;
                    },
                },
            }),
        ];
    },

    addInputRules() {
        return [
            new InputRule({
                find: /\$([^$\n]+)\$$/,
                handler: ({ range, match, chain }) => {
                    const code = match[1];
                    chain()
                        .deleteRange(range)
                        .insertContent({ type: this.name, attrs: { code } })
                        .insertContent(' ')
                        .run();
                },
            }),
        ];
    },
});
