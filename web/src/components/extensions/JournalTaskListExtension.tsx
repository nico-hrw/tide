import React, { useMemo, useState, useRef } from 'react';
import { mergeAttributes, Node } from '@tiptap/core';
import { ReactNodeViewRenderer, NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { useDataStore } from '@/store/useDataStore';
import type { TaskItem } from '@/store/slices/types';
import { DT } from '@/lib/designTokens';

function getTodayDateString(): string {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function getDescriptionSnippet(raw?: string): string {
    if (!raw) return '';
    const stripped = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return stripped.length > 140 ? `${stripped.slice(0, 137)}...` : stripped;
}

function formatStatusLabel(task: TaskItem): string {
    if (task.status === 'in_progress') return 'In Bearbeitung';
    if (task.isCompleted || task.status === 'completed') return 'Erledigt';
    return 'Offen';
}

function formatPriorityLabel(priority?: TaskItem['priority']): string {
    if (priority === 'high') return 'Hoch';
    if (priority === 'low') return 'Niedrig';
    return 'Mittel';
}

const JournalTaskListNodeView: React.FC<NodeViewProps> = ({ node }) => {
    const attrDate = typeof node.attrs.journalDate === 'string' ? node.attrs.journalDate : '';
    const activeNoteId = useDataStore((s) => s.activeNoteId);
    const notes = useDataStore((s) => s.notes);
    const tasks = useDataStore((s) => s.tasks);
    const toggleTask = useDataStore((s) => s.toggleTask);
    const addTask = useDataStore((s) => s.addTask);
    const updateTask = useDataStore((s) => s.updateTask);
    const activeSafes = useDataStore((s) => s.activeSafes);

    const [query, setQuery] = useState('');
    const [selectedIndex, setSelectedIndex] = useState(-1);
    const [isDropdownOpen, setIsDropdownOpen] = useState(false);
    const [hoveredTaskId, setHoveredTaskId] = useState<string | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);

    const noteJournalDate = useMemo(() => {
        if (!activeNoteId) return '';
        const activeNote = notes.find((n) => n.id === activeNoteId);
        const meta = activeNote?.metadata as { journalDate?: unknown } | undefined;
        return typeof meta?.journalDate === 'string' ? meta.journalDate : '';
    }, [activeNoteId, notes]);

    const journalDate = (attrDate || noteJournalDate).slice(0, 10);
    const todayStr = getTodayDateString();

    const dayTasks = useMemo(() => {
        if (!journalDate) return [];
        return tasks.filter(
            (t) =>
                !t.isArchived &&
                (t.dueDate?.slice(0, 10) === journalDate ||
                    t.scheduledDate?.slice(0, 10) === journalDate)
        );
    }, [tasks, journalDate]);

    const trimmedQuery = query.trim().toLowerCase();
    const suggestions = useMemo(() => {
        if (!trimmedQuery) return [];
        return tasks
            .filter((t) => {
                if (t.isCompleted || t.isArchived) return false;
                const taskDate = t.dueDate?.slice(0, 10) || t.scheduledDate?.slice(0, 10) || '';
                const hasNoDate = !t.dueDate && !t.scheduledDate;
                const isOverdue = Boolean(taskDate) && taskDate < todayStr;
                if (!hasNoDate && !isOverdue) return false;
                return t.title.toLowerCase().includes(trimmedQuery);
            })
            .slice(0, 8);
    }, [tasks, trimmedQuery, todayStr]);

    const handleSelectSuggestion = (task: TaskItem) => {
        if (!journalDate) return;
        void updateTask(task.id, { dueDate: journalDate, scheduledDate: journalDate });
        setQuery('');
        setSelectedIndex(-1);
        setIsDropdownOpen(false);
    };

    const handleCreateTask = () => {
        const title = query.trim();
        if (!title || !journalDate) return;
        void addTask({
            title,
            isCompleted: false,
            status: 'todo',
            priority: 'medium',
            dueDate: journalDate,
            scheduledDate: journalDate,
            safe: activeSafes[0] || 'main',
        });
        setQuery('');
        setSelectedIndex(-1);
        setIsDropdownOpen(false);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation?.();

        if (e.key === 'ArrowDown') {
            if (suggestions.length > 0) {
                e.preventDefault();
                setIsDropdownOpen(true);
                setSelectedIndex((prev) => (prev + 1) % suggestions.length);
            }
            return;
        }
        if (e.key === 'ArrowUp') {
            if (suggestions.length > 0) {
                e.preventDefault();
                setIsDropdownOpen(true);
                setSelectedIndex((prev) => (prev <= 0 ? -1 : prev - 1));
            }
            return;
        }
        if (e.key === 'Escape') {
            e.preventDefault();
            setIsDropdownOpen(false);
            setSelectedIndex(-1);
            return;
        }
        if (e.key === 'Enter') {
            e.preventDefault();
            if (isDropdownOpen && selectedIndex >= 0 && suggestions[selectedIndex]) {
                handleSelectSuggestion(suggestions[selectedIndex]);
            } else {
                handleCreateTask();
            }
        }
    };

    const stopEditorDrag = (e: React.MouseEvent) => {
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation?.();
    };

    return (
        <NodeViewWrapper
            as="div"
            data-type="journal-task-list"
            data-journal-date={journalDate}
            contentEditable={false}
            className="my-2 select-none"
        >
            <div className="flex flex-col gap-1">
                {dayTasks.map((task) => {
                    const dateText = (task.dueDate || task.scheduledDate || '').slice(0, 10);
                    const snippet = getDescriptionSnippet(task.description);
                    const isHovered = hoveredTaskId === task.id;

                    return (
                        <div
                            key={task.id}
                            className="group relative flex items-center gap-2 py-0.5 rounded-md hover:bg-t2-hover/60 px-1 -mx-1 transition-colors"
                            onMouseEnter={() => setHoveredTaskId(task.id)}
                            onMouseLeave={() => setHoveredTaskId((cur) => (cur === task.id ? null : cur))}
                        >
                            <button
                                type="button"
                                role="checkbox"
                                aria-checked={task.isCompleted}
                                aria-label={task.title}
                                onMouseDown={stopEditorDrag}
                                onClick={(e) => {
                                    e.preventDefault();
                                    stopEditorDrag(e);
                                    void toggleTask(task.id);
                                }}
                                className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                                    task.isCompleted
                                        ? 'border-t2-accent bg-t2-accent/15 text-t2-accent'
                                        : 'border-t2-line hover:border-t2-accent text-t2-ink-2'
                                }`}
                            >
                                {task.isCompleted && (
                                    <svg
                                        width="10"
                                        height="10"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="3"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                    >
                                        <polyline points="20 6 9 17 4 12" />
                                    </svg>
                                )}
                            </button>

                            <button
                                type="button"
                                onMouseDown={stopEditorDrag}
                                onClick={(e) => {
                                    e.preventDefault();
                                    stopEditorDrag(e);
                                    window.dispatchEvent(
                                        new CustomEvent('tide:navigate', {
                                            detail: { tab: 'todos', taskId: task.id },
                                        })
                                    );
                                }}
                                className={`flex-1 text-left text-sm truncate cursor-pointer transition-colors ${
                                    task.isCompleted
                                        ? 'line-through text-t2-ink-3'
                                        : 'text-t2-ink hover:text-t2-accent'
                                }`}
                            >
                                {task.title}
                            </button>

                            <button
                                type="button"
                                aria-label="Aus Tag entfernen"
                                title="Aus Tag entfernen"
                                onMouseDown={stopEditorDrag}
                                onClick={(e) => {
                                    e.preventDefault();
                                    stopEditorDrag(e);
                                    void updateTask(task.id, {
                                        dueDate: undefined,
                                        scheduledDate: undefined,
                                    });
                                }}
                                className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 rounded text-t2-ink-3 hover:text-t2-ink hover:bg-t2-sub transition-opacity cursor-pointer shrink-0"
                            >
                                <svg
                                    width="13"
                                    height="13"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                >
                                    <line x1="18" y1="6" x2="6" y2="18" />
                                    <line x1="6" y1="6" x2="18" y2="18" />
                                </svg>
                            </button>

                            {isHovered && (
                                <div
                                    role="tooltip"
                                    style={{ boxShadow: DT.shadowFloat, borderRadius: DT.radius }}
                                    className="pointer-events-none absolute left-6 top-full mt-1 z-50 w-72 p-3 bg-t2-surface border border-t2-line text-t2-ink text-xs"
                                >
                                    <div className="font-semibold text-t2-ink truncate mb-1.5">
                                        {task.title}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-t2-ink-2 mb-1.5">
                                        <span className="px-1.5 py-0.5 rounded bg-t2-sub border border-t2-line-soft">
                                            {formatStatusLabel(task)}
                                        </span>
                                        <span className="px-1.5 py-0.5 rounded bg-t2-sub border border-t2-line-soft">
                                            Priorität: {formatPriorityLabel(task.priority)}
                                        </span>
                                        {dateText && (
                                            <span className="px-1.5 py-0.5 rounded bg-t2-sub border border-t2-line-soft">
                                                {dateText}
                                            </span>
                                        )}
                                    </div>
                                    {snippet && (
                                        <p className="text-t2-ink-2 line-clamp-2 mb-1.5 leading-relaxed">
                                            {snippet}
                                        </p>
                                    )}
                                    {task.tags && task.tags.length > 0 && (
                                        <div className="flex flex-wrap gap-1 pt-1 border-t border-t2-line-soft">
                                            {task.tags.map((tag) => (
                                                <span
                                                    key={tag}
                                                    className="px-1.5 py-0.5 rounded text-[10px] bg-t2-sub text-t2-accent"
                                                >
                                                    #{tag}
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    );
                })}

                <div className="relative flex items-center gap-2 py-0.5 px-1 -mx-1">
                    <span
                        aria-hidden="true"
                        className="w-4 h-4 rounded-[4px] border border-t2-line shrink-0"
                    />
                    <input
                        ref={inputRef}
                        type="text"
                        value={query}
                        placeholder="neuen Tag planen"
                        onMouseDown={stopEditorDrag}
                        onFocus={() => {
                            if (trimmedQuery) setIsDropdownOpen(true);
                        }}
                        onBlur={() => {
                            setTimeout(() => setIsDropdownOpen(false), 120);
                        }}
                        onChange={(e) => {
                            const nextVal = e.target.value;
                            setQuery(nextVal);
                            setSelectedIndex(-1);
                            setIsDropdownOpen(nextVal.trim().length > 0);
                        }}
                        onKeyDown={handleKeyDown}
                        className="flex-1 bg-transparent border-0 outline-none text-sm text-t2-ink placeholder:text-t2-ink-3 py-0.5"
                    />

                    {isDropdownOpen && suggestions.length > 0 && (
                        <div
                            style={{ boxShadow: DT.shadowFloat, borderRadius: DT.radius }}
                            className="absolute left-0 top-full mt-1 z-50 w-full max-w-md bg-t2-surface border border-t2-line overflow-hidden py-1"
                        >
                            {suggestions.map((s, idx) => {
                                const prevDate = (s.dueDate || s.scheduledDate || '').slice(0, 10);
                                const isActive = idx === selectedIndex;
                                return (
                                    <button
                                        key={s.id}
                                        type="button"
                                        onMouseDown={(e) => {
                                            e.preventDefault();
                                            stopEditorDrag(e);
                                            handleSelectSuggestion(s);
                                        }}
                                        className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-xs cursor-pointer transition-colors ${
                                            isActive
                                                ? 'bg-t2-hover text-t2-ink'
                                                : 'text-t2-ink hover:bg-t2-hover/70'
                                        }`}
                                    >
                                        <span className="truncate font-medium">{s.title}</span>
                                        <span className="shrink-0 text-[11px] text-t2-ink-3">
                                            {prevDate ? prevDate : 'Ohne Datum'}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
        </NodeViewWrapper>
    );
};

export const JournalTaskListExtension = Node.create({
    name: 'journalTaskList',
    group: 'block',
    atom: true,
    draggable: true,
    selectable: true,

    addAttributes() {
        return {
            journalDate: {
                default: '',
                parseHTML: (el) => el.getAttribute('data-journal-date') || '',
                renderHTML: (attrs) =>
                    attrs.journalDate
                        ? { 'data-journal-date': String(attrs.journalDate) }
                        : {},
            },
        };
    },

    parseHTML() {
        return [{ tag: 'div[data-type="journal-task-list"]' }];
    },

    renderHTML({ HTMLAttributes }) {
        return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'journal-task-list' })];
    },

    addNodeView() {
        return ReactNodeViewRenderer(JournalTaskListNodeView);
    },
});
