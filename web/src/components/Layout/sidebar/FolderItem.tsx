import { Plus, Folder, FolderOpen, Book, BookOpen, Trash, Edit2, Share, Eye, EyeOff, ChevronRight, MessageSquare, User, Lock, Pin, Users, Puzzle, Globe, Check, Loader2, X, FileText } from "lucide-react";
import { useState, useEffect, useRef, useMemo } from "react";
import { motion, Reorder, AnimatePresence } from "framer-motion";
import { Tab } from '@/components/Layout/TabList';
import { useHighlight } from "@/components/HighlightContext";
import { useDataStore } from "@/store/useDataStore";
import { useDragGhost } from "@/store/useDragGhost";
import { apiFetch } from "@/lib/api";
import { isItemUnlocked } from "@/lib/pinSecurity";
import type { DecryptedFile, ContextMenuEvent } from "./types";
import { FileItem, AnimatedLinkingText, isTouchDevice } from "./FileItem";

interface JournalMetadata {
    journalRole?: string;
    journalDate?: string;
    journalKey?: string;
}

export interface FolderItemProps {
    folder: DecryptedFile;
    allFiles: DecryptedFile[];
    level: number;
    onSelect: (id: string, title: string) => void;
    onDelete: (e: React.MouseEvent, id: string) => void;
    onRename: (e: React.MouseEvent, id: string, currentTitle: string) => void;
    onVisibility: (e: React.MouseEvent, id: string, currentVisibility: string) => void;
    onShare: (e: React.MouseEvent, id: string) => void;
    editingId?: string | null;
    onRenameSubmit?: (id: string, newTitle: string) => void;
    onCreateFolder?: (parentId: string | null, color?: string) => void;
    onMoveItem?: (id: string, newParentId: string | null) => void;
    onDragStart: (e: React.DragEvent, id: string) => void;
    onContextMenu: (e: ContextMenuEvent, id: string, type: 'file' | 'folder') => void;
    hiddenThemeIds?: string[];
    onToggleThemeVisibility?: (id: string) => void;
    viewMode?: 'files' | 'calendar';
    enabledExtensions?: string[];
    myId?: string;
    index?: number;
    dropIndicator?: { id: string, zone: 'top' | 'middle' | 'bottom' } | null;
    setDropIndicator?: (indicator: { id: string, zone: 'top' | 'middle' | 'bottom' } | null) => void;
    orderedNoteIds?: string[];
    setOrderedNoteIds?: (ids: string[]) => void;
    handleReorder?: (newItems: DecryptedFile[]) => void;
    activeTabId?: string;
    openTabs?: Tab[];
}

export const FolderItem = ({ folder, allFiles, level, onSelect, onDelete, onRename, onVisibility, onShare, editingId, onRenameSubmit, onCreateFolder, onMoveItem, onDragStart, onContextMenu, viewMode, enabledExtensions, myId, index, dropIndicator, setDropIndicator, orderedNoteIds, setOrderedNoteIds, handleReorder, activeTabId, openTabs }: FolderItemProps) => {
    const [isLoading, setIsLoading] = useState(false);
    const folderMeta = (folder.metadata ?? undefined) as JournalMetadata | undefined;
    const isJournalRoot = folder.type === 'folder' && (folderMeta?.journalRole === 'root' || (folder.parent_id === null && folder.title === 'Journal'));
    const journalRole = typeof folderMeta?.journalRole === 'string' ? folderMeta.journalRole : undefined;
    const isJournalArchiveContainer =
        journalRole === 'archive' || journalRole === 'year' || journalRole === 'month' || journalRole === 'week';

    const children = useMemo(() => allFiles.filter(f => f.parent_id === folder.id), [allFiles, folder.id]);
    const sortedChildren = useMemo(() => {
        if (isJournalRoot) {
            return [...children].sort((a, b) => {
                const metaA = (a.metadata ?? undefined) as JournalMetadata | undefined;
                const metaB = (b.metadata ?? undefined) as JournalMetadata | undefined;
                const roleA = metaA?.journalRole;
                const roleB = metaB?.journalRole;
                const rankA = roleA === 'day' ? 0 : roleA === 'archive' ? 1 : 2;
                const rankB = roleB === 'day' ? 0 : roleB === 'archive' ? 1 : 2;
                if (rankA !== rankB) return rankA - rankB;

                if (rankA === 0) {
                    const dateA = typeof metaA?.journalDate === 'string' ? metaA.journalDate : '';
                    const dateB = typeof metaB?.journalDate === 'string' ? metaB.journalDate : '';
                    if (dateA && dateB && dateA !== dateB) {
                        return dateA.localeCompare(dateB, undefined, { numeric: true });
                    }
                    if (dateA && !dateB) return -1;
                    if (!dateA && dateB) return 1;
                }

                return a.id.localeCompare(b.id);
            });
        }

        if (isJournalArchiveContainer) {
            return [...children].sort((a, b) => {
                const metaA = (a.metadata ?? undefined) as JournalMetadata | undefined;
                const metaB = (b.metadata ?? undefined) as JournalMetadata | undefined;
                const keyA =
                    (typeof metaA?.journalKey === 'string' && metaA.journalKey) ||
                    (typeof metaA?.journalDate === 'string' && metaA.journalDate) ||
                    '';
                const keyB =
                    (typeof metaB?.journalKey === 'string' && metaB.journalKey) ||
                    (typeof metaB?.journalDate === 'string' && metaB.journalDate) ||
                    '';
                if (keyA && keyB && keyA !== keyB) {
                    return keyB.localeCompare(keyA, undefined, { numeric: true });
                }
                if (keyA && !keyB) return -1;
                if (!keyA && keyB) return 1;

                return b.title.localeCompare(a.title, undefined, { numeric: true }) || a.id.localeCompare(b.id);
            });
        }

        return [...children].sort((a, b) => {
            // Folders first
            if (a.type === 'folder' && b.type !== 'folder') return -1;
            if (a.type !== 'folder' && b.type === 'folder') return 1;

            // Custom order if any
            if (orderedNoteIds && orderedNoteIds.length > 0) {
                const indexA = orderedNoteIds.indexOf(a.id);
                const indexB = orderedNoteIds.indexOf(b.id);
                if (indexA !== -1 && indexB !== -1) return indexA - indexB;
                if (indexA !== -1) return -1;
                if (indexB !== -1) return 1;
            }

            // Most recently updated/created first
            const itemA = a as { updated_at?: string; created_at?: string };
            const itemB = b as { updated_at?: string; created_at?: string };
            const timeA = new Date(itemA.updated_at || a.metadata?.updated_at || itemA.created_at || a.metadata?.created_at || 0).getTime();
            const timeB = new Date(itemB.updated_at || b.metadata?.updated_at || itemB.created_at || b.metadata?.created_at || 0).getTime();
            if (timeB !== timeA) return timeB - timeA;

            // Tiebreaker
            return a.id.localeCompare(b.id);
        });
    }, [children, orderedNoteIds, isJournalRoot, isJournalArchiveContainer]);
    const { highlight } = useHighlight();
    const { fetchDirectory, loadedDirectories, openFolderIds, toggleFolder } = useDataStore();
    const isOpen = openFolderIds.has(folder.id);
    const isLocked = Boolean(folder.metadata?.has_custom_password || folder.metadata?.security_settings?.has_custom_password || (typeof folder.title === 'string' && folder.title.startsWith('#')));

    // Touch long-press handling
    const touchStartRef = useRef<{ x: number; y: number } | null>(null);
    const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const isLongPressTriggeredRef = useRef(false);

    useEffect(() => {
        return () => {
            if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
        };
    }, []);

    const isDescendant = (parentCandidateId: string, childCandidateId: string): boolean => {
        let curr = allFiles.find(f => f.id === childCandidateId);
        let depth = 0;
        while (curr && curr.parent_id && depth < 20) {
            if (curr.parent_id === parentCandidateId) return true;
            curr = allFiles.find(f => f.id === curr!.parent_id);
            depth++;
        }
        return false;
    };

    const handleToggle = async (e: React.MouseEvent) => {
        if (isLongPressTriggeredRef.current) {
            e.preventDefault();
            e.stopPropagation();
            return;
        }
        e.stopPropagation();

        const isFolderProtected = !!(folder.metadata?.has_custom_password || folder.metadata?.security_settings?.has_custom_password);
        if (isFolderProtected && !isOpen && !isItemUnlocked(folder.id, folder.metadata?.security_settings || folder.metadata)) {
            window.dispatchEvent(new CustomEvent('tide:prompt-pin', {
                detail: {
                    id: folder.id,
                    title: folder.title,
                    type: 'folder',
                    metadata: folder.metadata
                }
            }));
            return;
        }

        if (!isOpen) {
            // Expand
            setIsLoading(true);
            await fetchDirectory(folder.id);
            setIsLoading(false);
            toggleFolder(folder.id, true);
        } else {
            // Collapse
            toggleFolder(folder.id, false);
        }
    };

    return (
        <div>
            <motion.div
                data-folder-id={folder.id}
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ type: 'spring', stiffness: 350, damping: 40, mass: 0.8, delay: (index || 0) * 0.03 }}
                draggable={!isTouchDevice && !isJournalRoot}
                style={{
                    WebkitTouchCallout: 'none',
                    userSelect: 'none',
                }}
                onTouchStart={(e) => {
                    if (e.touches.length !== 1) return;
                    const touch = e.touches[0];
                    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
                    isLongPressTriggeredRef.current = false;
                    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
                    longPressTimerRef.current = setTimeout(() => {
                        isLongPressTriggeredRef.current = true;
                        onContextMenu({
                            clientX: touch.clientX,
                            clientY: touch.clientY,
                            preventDefault: () => {},
                            stopPropagation: () => {},
                        }, folder.id, 'folder');
                    }, 450);
                }}
                onTouchMove={(e) => {
                    if (!touchStartRef.current || !longPressTimerRef.current) return;
                    const touch = e.touches[0];
                    const dx = touch.clientX - touchStartRef.current.x;
                    const dy = touch.clientY - touchStartRef.current.y;
                    if (Math.hypot(dx, dy) > 10) {
                        clearTimeout(longPressTimerRef.current);
                        longPressTimerRef.current = null;
                    }
                }}
                onTouchEnd={(e) => {
                    if (longPressTimerRef.current) {
                        clearTimeout(longPressTimerRef.current);
                        longPressTimerRef.current = null;
                    }
                    if (isLongPressTriggeredRef.current) {
                        e.preventDefault();
                        setTimeout(() => {
                            isLongPressTriggeredRef.current = false;
                        }, 150);
                    }
                }}
                onTouchCancel={() => {
                    if (longPressTimerRef.current) {
                        clearTimeout(longPressTimerRef.current);
                        longPressTimerRef.current = null;
                    }
                    isLongPressTriggeredRef.current = false;
                }}
                onDragStart={(e: any) => {
                    try {
                        e.dataTransfer.setData("text/plain", folder.id);
                        e.dataTransfer.effectAllowed = "move";
                    } catch {}
                    onDragStart(e, folder.id);
                }}
                onContextMenu={(e: any) => onContextMenu(e, folder.id, 'folder')}
                onDragOver={level > 0 ? (e: React.DragEvent) => {
                    if (e.dataTransfer.types.includes('tide/calendar-event')) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                } : undefined}
                onDrop={level > 0 ? (e: React.DragEvent) => {
                    if (e.dataTransfer.types.includes('tide/calendar-event')) return;
                    e.preventDefault();
                    e.stopPropagation();
                    const id = e.dataTransfer.getData("text/plain");
                    if (id && id !== folder.id && !isDescendant(id, folder.id)) onMoveItem?.(id, folder.id);
                } : undefined}
                onClick={handleToggle}
                className={`group flex items-center justify-between w-full px-2 py-1 min-h-[28px] rounded-lg cursor-pointer transition-colors duration-150 hover:bg-t2-hover interactive-hover`}
            >
                <div className="flex items-center gap-1.5 truncate flex-1">
                    <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0 text-t2-ink-3  group-hover:text-t2-ink-2  transition-colors">
                        <ChevronRight size={12} className={`shrink-0 transition-transform duration-150 ${isOpen ? 'rotate-90' : ''}`} />
                    </span>
                    <div className="relative shrink-0 flex items-center justify-center">
                        {isLoading ? (
                            <Loader2 size={15} className="text-t2-ink-3 animate-spin shrink-0" />
                        ) : isJournalRoot ? (
                            isOpen ? (
                                <BookOpen size={15} className="text-t2-ink-3 shrink-0" />
                            ) : (
                                <Book size={15} className="text-t2-ink-3 shrink-0" />
                            )
                        ) : isOpen ? (
                            <FolderOpen size={15} className="text-t2-ink-3  shrink-0" />
                        ) : (
                            <Folder size={15} className="text-t2-ink-3  shrink-0" />
                        )}
                        {isLocked && (
                            <span title="PIN-geschützt" className="absolute -bottom-1 -right-1 flex items-center justify-center p-[1px] bg-t2-surface  rounded-full shadow-xs">
                                <Lock size={8} className="text-t2-ink " strokeWidth={2.5} />
                            </span>
                        )}
                    </div>
                    {(folder as any).share_status === 'shared' && (
                        <span className="shrink-0 w-1.5 h-1.5 rounded-full bg-t2-accent" title="Geteilter Ordner" />
                    )}
                    {editingId === folder.id ? (
                        <input
                            autoFocus
                            onFocus={(e) => e.target.select()}
                            defaultValue={folder.title}
                            onClick={(e) => e.stopPropagation()}
                            onBlur={(e) => onRenameSubmit?.(folder.id, e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && onRenameSubmit?.(folder.id, e.currentTarget.value)}
                            className="w-full bg-t2-surface  border border-t2-line  rounded px-1 text-sm outline-none font-normal text-t2-ink "
                        />
                    ) : (
                        <span className="text-sm font-semibold text-t2-ink  truncate">
                            {folder.title.startsWith('#') ? folder.title.slice(1).trim() : folder.title}
                        </span>
                    )}
                </div>
            </motion.div>
            <AnimatePresence initial={false}>
                {isOpen && (
                    <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
                        className="overflow-hidden"
                    >
                        <div
                            onDragOver={(e) => {
                        if (e.dataTransfer.types.includes('tide/calendar-event')) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                    }}
                    onDrop={(e) => {
                        if (e.dataTransfer.types.includes('tide/calendar-event')) return;
                        if (e.target === e.currentTarget) {
                            e.preventDefault();
                            e.stopPropagation();
                            const id = e.dataTransfer.getData("text/plain");
                            if (id && id !== folder.id && !isDescendant(id, folder.id)) onMoveItem?.(id, folder.id);
                        }
                    }}
                    className="relative mt-0.5 ml-3 pl-2.5 border-l border-t2-line  space-y-0.5 min-h-[10px]"
                >
                    {children.length === 0 ? (
                        <div
                            onDragOver={(e) => {
                                if (e.dataTransfer.types.includes('tide/calendar-event')) return;
                                e.preventDefault();
                                e.stopPropagation();
                                e.dataTransfer.dropEffect = 'move';
                            }}
                            onDrop={(e) => {
                                if (e.dataTransfer.types.includes('tide/calendar-event')) return;
                                e.preventDefault();
                                e.stopPropagation();
                                const id = e.dataTransfer.getData("text/plain");
                                if (id && id !== folder.id && !isDescendant(id, folder.id)) onMoveItem?.(id, folder.id);
                            }}
                            className="py-1.5 px-2 text-[11px] text-t2-ink-3  italic rounded-md border border-dashed border-t2-line  transition-colors hover:border-t2-accent  hover:bg-t2-sub"
                        >
                            Leer (hier ablegen)
                        </div>
                    ) : (
                        <>
                            {sortedChildren.map((f, i) => (
                            <div
                                key={f.id}
                                className={
                                    dropIndicator?.id === f.id && dropIndicator.zone === 'top'
                                        ? 'shadow-[inset_0_2px_0_0_#60a5fa] rounded-t'
                                        : dropIndicator?.id === f.id && dropIndicator.zone === 'bottom'
                                        ? 'shadow-[inset_0_-2px_0_0_#60a5fa] rounded-b'
                                        : ''
                                }
                                onDragOver={(e: React.DragEvent) => {
                                    if (e.dataTransfer.types.includes('tide/calendar-event')) return;
                                    e.preventDefault();
                                    e.stopPropagation();
                                    e.dataTransfer.dropEffect = 'move';
                                    const rowHeight = 32;
                                    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                                    const y = e.clientY - rect.top;
                                    let zone: 'top' | 'middle' | 'bottom' = 'middle';
                                    if (f.type === 'folder') {
                                        if (y < rowHeight * 0.3) zone = 'top';
                                        else if (y > rowHeight * 0.7) zone = 'bottom';
                                    } else {
                                        zone = y < rowHeight / 2 ? 'top' : 'bottom';
                                    }
                                    if (dropIndicator?.id !== f.id || dropIndicator?.zone !== zone) {
                                        setDropIndicator?.({ id: f.id, zone });
                                    }
                                }}
                                onDragLeave={(e: React.DragEvent) => {
                                    const related = e.relatedTarget as Node | null;
                                    if (related && (e.currentTarget as HTMLElement).contains(related)) return;
                                    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                                    if (e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
                                        return;
                                    }
                                    setDropIndicator?.(null);
                                }}
                                onDrop={(e: React.DragEvent) => {
                                    if (e.dataTransfer.types.includes('tide/calendar-event')) return;
                                    e.preventDefault();
                                    e.stopPropagation();
                                    const zone = dropIndicator?.zone || 'bottom';
                                    setDropIndicator?.(null);
                                    const draggedId = e.dataTransfer.getData("text/plain");
                                    if (!draggedId || draggedId === f.id) return;

                                    if (zone === 'middle' && f.type === 'folder') {
                                        if (draggedId !== f.id && !isDescendant(draggedId, f.id)) {
                                            onMoveItem?.(draggedId, f.id);
                                        }
                                        return;
                                    }

                                    const draggedFile = allFiles.find(o => o.id === draggedId);
                                    if (!draggedFile) return;

                                    // If moved to a new folder, trigger move
                                    if (draggedFile.parent_id !== folder.id) {
                                        onMoveItem?.(draggedId, folder.id);
                                    }

                                    // Local reorder within the folder using orderedNoteIds
                                    if (orderedNoteIds && setOrderedNoteIds) {
                                        const sortedChildren = children.sort((a, b) => {
                                            const iA = orderedNoteIds.indexOf(a.id);
                                            const iB = orderedNoteIds.indexOf(b.id);
                                            if (iA === -1 && iB === -1) return 0;
                                            if (iA === -1) return 1;
                                            if (iB === -1) return -1;
                                            return iA - iB;
                                        });
                                        const newChildren = sortedChildren.filter(o => o.id !== draggedId);
                                        let dropIdx = newChildren.findIndex(o => o.id === f.id);
                                        if (zone === 'bottom') dropIdx += 1;
                                        newChildren.splice(dropIdx, 0, draggedFile);

                                        // Update global orderedNoteIds
                                        const newOrderedIds = [...orderedNoteIds];
                                        // Remove draggedId from its old place
                                        const oldIdx = newOrderedIds.indexOf(draggedId);
                                        if (oldIdx !== -1) newOrderedIds.splice(oldIdx, 1);
                                        // Insert it relative to the target item in global order
                                        const targetGlobalIdx = newOrderedIds.indexOf(f.id);
                                        if (targetGlobalIdx !== -1) {
                                            newOrderedIds.splice(zone === 'bottom' ? targetGlobalIdx + 1 : targetGlobalIdx, 0, draggedId);
                                        } else {
                                            newOrderedIds.push(draggedId);
                                        }
                                        setOrderedNoteIds(newOrderedIds);
                                    }
                                }}
                            >
                                {f.type === 'folder' ? (
                                    <div className={`relative ${dropIndicator?.id === f.id && dropIndicator.zone === 'middle' ? 'ring-2 ring-t2-accent bg-t2-sub rounded-lg' : ''}`}>
                                        <FolderItem
                                            index={i}
                                            folder={f}
                                            allFiles={allFiles}
                                            level={level + 1}
                                            onSelect={onSelect}
                                            onDelete={onDelete}
                                            onRename={onRename}
                                            onVisibility={onVisibility}
                                            onShare={onShare}
                                            editingId={editingId}
                                            onRenameSubmit={onRenameSubmit}
                                            onCreateFolder={onCreateFolder}
                                            onMoveItem={onMoveItem}
                                            onDragStart={onDragStart}
                                            onContextMenu={onContextMenu}
                                            enabledExtensions={enabledExtensions}
                                            myId={myId}
                                            dropIndicator={dropIndicator}
                                            setDropIndicator={setDropIndicator}
                                            orderedNoteIds={orderedNoteIds}
                                            setOrderedNoteIds={setOrderedNoteIds}
                                            handleReorder={handleReorder}
                                            activeTabId={activeTabId}
                                            openTabs={openTabs}
                                        />
                                    </div>
                                ) : (
                                    <FileItem
                                        index={i}
                                        file={f}
                                        level={level + 1}
                                        onSelect={onSelect}
                                        onDelete={onDelete}
                                        onRename={onRename}
                                        onVisibility={onVisibility}
                                        onShare={onShare}
                                        editingId={editingId}
                                        onRenameSubmit={onRenameSubmit}
                                        onDragStart={onDragStart}
                                        onContextMenu={onContextMenu}
                                        enabledExtensions={enabledExtensions}
                                        myId={myId}
                                        activeTabId={activeTabId}
                                        openTabs={openTabs}
                                    />
                                )}
                            </div>
                        ))}
                    </>
                    )}
                </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
};


