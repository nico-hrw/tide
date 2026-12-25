"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import DT from "@/lib/designTokens";
import SidebarIsland from "./sidebar/SidebarIsland";
import SidebarRailView from "./sidebar/SidebarRailView";
import AvatarMenu from "./AvatarMenu";
import { useDataStore } from "@/store/useDataStore";
import { useSocialStore } from "@/store/useSocialStore";
import { apiFetch } from "@/lib/api";
import SecuritySettingsModal from "@/components/Security/SecuritySettingsModal";
import { askPin } from "@/lib/dialogHost";
import { ItemSecuritySettings, isItemUnlocked } from "@/lib/pinSecurity";
import { Check, Home, Users } from "lucide-react";
import { GingerbreadHouseIcon, useIsChristmasTheme } from "@/components/Theme/ChristmasDecorations";
import type { DecryptedFile, ContextMenuEvent, DropIndicator, SidebarProps } from "./sidebar/types";

declare module "./sidebar/types" {
    interface DecryptedFile {
        updatedAt?: string | number | Date;
        createdAt?: string | number | Date;
    }
}

interface SecurityItemMetadata {
    security_settings?: ItemSecuritySettings;
    has_custom_password?: boolean;
    pwd_salt?: string;
    pin_hash?: string;
    frequency?: ItemSecuritySettings['frequency'];
    [key: string]: unknown;
}

interface SecurityModalItem {
    id: string;
    title: string;
    type: 'file' | 'folder' | 'note' | 'canvas';
    metadata?: SecurityItemMetadata;
}
import SidebarQuickNotes from "./sidebar/SidebarQuickNotes";
import SidebarNavTree from "./sidebar/SidebarNavTree";
import SidebarContextMenu from "./sidebar/SidebarContextMenu";
import type { FileContextMenuState, SidebarContextMenuState } from "./sidebar/SidebarContextMenu";
import { useSidebarUserProfile } from "./sidebar/SidebarUserMenu";
import { filterFilesBySafe } from "./sidebar/SidebarFiles";
import * as actions from "./sidebar/sidebarActions";

export default function Sidebar({
    files,
    onFileSelect,
    onNewNote,
    onDeleteNote,
    onRenameNote,
    onToggleVisibility,
    onShare,
    onOpenMessages,
    editingFileId,
    onRenameSubmit,
    onCreateFolder,
    onMoveItem,
    selectedDate,
    onDateSelect,
    hiddenThemeIds,
    onToggleThemeVisibility,
    onChatSelect,
    eventGroups,
    onCreateEventGroup,
    onUpdateEventGroup,
    enabledExtensions,
    onOpenSettings,
    userProfile: propProfile,
    openTabs,
    activeTabId,
    onTabSelect,
    onTabClose,
    onTabsReorder,
    onOpenCalendar,
    onOpenStudium,
    onOpenSocial,
    onOpenHome,
    isAvatarMenuOpen,
    setIsAvatarMenuOpen,
    avatarMenuRef,
    onOpenTrash,
    onLogout,
    onOpenExams,
    railCollapsed = false,
    onExpandRail,
    onIslandHoverChange,
}: SidebarProps) {
    const { orderedNoteIds, setOrderedNoteIds, navigationMode } = useDataStore();
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const scrollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const clearScrollInterval = () => {
        if (scrollIntervalRef.current !== null) {
            clearInterval(scrollIntervalRef.current);
            scrollIntervalRef.current = null;
        }
    };

    const { myId, sidebarUserProfile } = useSidebarUserProfile();
    const [contextMenu, setContextMenu] = useState<FileContextMenuState | null>(null);
    const lastContextMenuOpenTimeRef = useRef(0);
    const [sidebarContextMenu, setSidebarContextMenu] = useState<SidebarContextMenuState | null>(null);
    const [dropIndicator, setDropIndicator] = useState<DropIndicator | null>(null);
    const [toastMessage, setToastMessage] = useState<string | null>(null);
    const [isBubbleTraversing, setIsBubbleTraversing] = useState(false);

    // Security & PIN Protection State
    const [securityModalItem, setSecurityModalItem] = useState<SecurityModalItem | null>(null);
    const [pinPromptItem, setPinPromptItem] = useState<(SecurityModalItem & { onUnlocked?: () => void }) | null>(null);

    // The password question runs through the central dialog queue (lib/dialogHost.ts).
    const pinEmail = propProfile?.email || sidebarUserProfile?.email;
    useEffect(() => {
        if (!pinPromptItem) return;
        const item = pinPromptItem;
        void askPin(item, { userEmail: pinEmail, onOpenSecuritySettings: () => setSecurityModalItem(item) }).then((pin) => {
            setPinPromptItem((cur) => (cur === item ? null : cur));
            if (pin !== null) item.onUnlocked?.();
        });
    }, [pinPromptItem, pinEmail]);

    const handleOpenSecuritySettings = (id: string) => {
        const target = files.find(f => f.id === id);
        if (target) {
            setSecurityModalItem({
                id: target.id,
                title: target.title,
                type: (target.type as 'file' | 'folder' | 'note' | 'canvas') || 'note',
                metadata: target.metadata
            });
        }
    };

    const handleSaveSecuritySettings = async (settings: ItemSecuritySettings | null) => {
        if (!securityModalItem) return;
        const itemId = securityModalItem.id;
        const target = files.find(f => f.id === itemId);
        const currentMeta = target?.metadata || {};
        const updatedMeta = settings ? {
            ...currentMeta,
            has_custom_password: true,
            pwd_salt: settings.pwd_salt,
            pin_hash: settings.pin_hash,
            security_settings: settings
        } : {
            ...currentMeta,
            has_custom_password: false,
            pwd_salt: undefined,
            pin_hash: undefined,
            security_settings: null
        };

        const res = await apiFetch(`/api/v1/files/${itemId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ metadata: updatedMeta })
        });
        if (!res.ok) {
            throw new Error('Fehler beim Speichern der Sicherheitseinstellungen.');
        }
        useDataStore.getState().updateFileRaw(itemId, { metadata: updatedMeta });
    };

    const handleProtectedSelect = (fileId: string, title: string) => {
        const target = files.find(f => f.id === fileId);
        const settings = target?.metadata?.security_settings || (target?.metadata?.has_custom_password ? target?.metadata : null);
        // Notes unlock in their own panel (same as links and tabs); only folders and canvases use the popup.
        const notePanel = !target?.type || target.type === 'note' || target.type === 'file';
        if (settings?.has_custom_password && !isItemUnlocked(fileId, settings) && !notePanel) {
            setPinPromptItem({
                id: fileId,
                title: title || target?.title || 'Notiz',
                type: (target?.type as 'file' | 'folder' | 'note' | 'canvas') || 'note',
                metadata: target?.metadata,
                onUnlocked: () => onFileSelect(fileId, title)
            });
            return;
        }
        onFileSelect(fileId, title);
    };

    const handleProtectedTabSelect = (tabId: string, tabType: Parameters<NonNullable<SidebarProps['onTabSelect']>>[1]) => {
        if (tabType === 'file') {
            const target = files.find(f => f.id === tabId);
            const settings = target?.metadata?.security_settings || (target?.metadata?.has_custom_password ? target?.metadata : null);
            if (settings?.has_custom_password && !isItemUnlocked(tabId, settings) && !(!target?.type || target.type === 'note' || target.type === 'file')) {
                setPinPromptItem({
                    id: tabId,
                    title: target?.title || 'Notiz',
                    type: (target?.type as 'file' | 'folder' | 'note' | 'canvas') || 'note',
                    metadata: target?.metadata,
                    onUnlocked: () => onTabSelect?.(tabId, tabType)
                });
                return;
            }
        }
        onTabSelect?.(tabId, tabType);
    };

    const userProfile = propProfile || sidebarUserProfile;
    const activeSafes = useDataStore((s) => s.activeSafes);
    const journalWorkspaces = useDataStore((s) => s.journalWorkspaces);
    const showSidebarJournal = useDataStore((s) => s.showSidebarJournal);
    const pendingRequests = useSocialStore((s) => s.pendingRequests);
    const unreadMessageCount = useSocialStore((s) => s.unreadMessageCount);
    const fetchPendingRequests = useSocialStore((s) => s.fetchPendingRequests);
    const clearUnreadMessages = useSocialStore((s) => s.clearUnreadMessages);
    const hasSocialNotification = pendingRequests.length > 0 || unreadMessageCount > 0;

    useEffect(() => {
        void fetchPendingRequests();
    }, [fetchPendingRequests]);

    const journalFolder = useMemo(
        () => files.find((f) => f.type === 'folder' && (f.metadata?.journalRole === 'root' || (f.parent_id === null && f.title === 'Journal'))),
        [files]
    );
    const showJournal = Boolean(
        showSidebarJournal && journalFolder && activeSafes.some((s) => journalWorkspaces.includes(s === 'Standard' ? 'main' : s))
    );

    const safeFilteredFiles = useMemo(() => {
        return filterFilesBySafe(files, activeSafes);
    }, [files, activeSafes]);

    const sidebarFiles = useMemo(() => {
        if (!showJournal || !journalFolder) return safeFilteredFiles;
        const journalIds = new Set<string>([journalFolder.id]);
        let added = true;
        while (added) {
            added = false;
            for (const f of files) {
                if (f.parent_id && journalIds.has(f.parent_id) && !journalIds.has(f.id)) {
                    journalIds.add(f.id);
                    added = true;
                }
            }
        }
        const safeIds = new Set(safeFilteredFiles.map((f) => f.id));
        const extraJournalItems = files.filter((f) => journalIds.has(f.id) && !safeIds.has(f.id));
        return extraJournalItems.length > 0 ? [...safeFilteredFiles, ...extraJournalItems] : safeFilteredFiles;
    }, [showJournal, journalFolder, files, safeFilteredFiles]);

    const topLevelItems = useMemo(() => {
        return safeFilteredFiles?.filter(f => f.parent_id === null && f.type !== 'event' && f.type !== 'canvas-asset' && (!(f as any).share_status || (f as any).share_status === 'owner')) || [];
    }, [safeFilteredFiles]);

    // Files shared with me (pending or accepted, not owned by me)
    const sharedWithMeItems = useMemo(() => {
        return safeFilteredFiles?.filter(f => {
            const status = (f as any).share_status;
            return status === 'pending' || status === 'accepted';
        }) || [];
    }, [safeFilteredFiles]);
    const pendingShareCount = sharedWithMeItems.filter(f => (f as any).share_status === 'pending').length;
    const [isSharedFolderOpen, setIsSharedFolderOpen] = useState(true);
    const orderedItems = useMemo(() => {
        const filteredTopLevel = journalFolder
            ? topLevelItems.filter((item) => item.id !== journalFolder.id)
            : topLevelItems;
        const sorted = [...filteredTopLevel].sort((a, b) => {
            const indexA = orderedNoteIds.indexOf(a.id);
            const indexB = orderedNoteIds.indexOf(b.id);
            if (indexA !== -1 && indexB !== -1) return indexA - indexB;
            if (indexA !== -1) return -1;
            if (indexB !== -1) return 1;
            // Deterministic fallback: Folders first
            if (a.type === 'folder' && b.type !== 'folder') return -1;
            if (a.type !== 'folder' && b.type === 'folder') return 1;
            // Most recently updated/created first
            const timeA = new Date(a.updatedAt || a.createdAt || 0).getTime();
            const timeB = new Date(b.updatedAt || b.createdAt || 0).getTime();
            if (timeB !== timeA) return timeB - timeA;
            // Stable tie-breaker by ID
            return a.id.localeCompare(b.id);
        });
        return Array.from(new Map(sorted.map(item => [item.id, item])).values());
    }, [topLevelItems, orderedNoteIds, journalFolder]);

    const handleReorder = (newItems: DecryptedFile[]) => {
        const newIds = newItems.map(i => i.id);
        const currentOtherIds = orderedNoteIds.filter(id => !topLevelItems.some(item => item.id === id));
        setOrderedNoteIds([...newIds, ...currentOtherIds]);
    };


    useEffect(() => {
        const handleTraversing = (e: Event) => {
            const customEvent = e as CustomEvent<{ active: boolean }>;
            setIsBubbleTraversing(Boolean(customEvent.detail?.active));
        };
        window.addEventListener('tide:bubble_traversing', handleTraversing);
        return () => window.removeEventListener('tide:bubble_traversing', handleTraversing);
    }, []);

    useEffect(() => {
        const handlePromptPin = (e: Event) => {
            const detail = (e as CustomEvent)?.detail;
            if (detail) {
                setPinPromptItem({
                    id: detail.id,
                    title: detail.title,
                    type: detail.type,
                    metadata: detail.metadata,
                    onUnlocked: () => {
                        if (detail.type === 'folder') {
                            useDataStore.getState().toggleFolder(detail.id, true);
                        }
                    }
                });
            }
        };
        window.addEventListener('tide:prompt-pin', handlePromptPin);
        return () => window.removeEventListener('tide:prompt-pin', handlePromptPin);
    }, []);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent | TouchEvent) => {
            if (Date.now() - lastContextMenuOpenTimeRef.current < 450) return;
            const target = event.target as HTMLElement | null;
            if (contextMenu && target && !target.closest?.('.context-menu')) {
                setContextMenu(null);
            }
            if (sidebarContextMenu && target && !target.closest?.('.context-menu')) {
                setSidebarContextMenu(null);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        document.addEventListener("touchstart", handleClickOutside);
        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
            document.removeEventListener("touchstart", handleClickOutside);
        };
    }, [contextMenu, sidebarContextMenu]);

    useEffect(() => {
        const handleDragEnd = () => {
            setDropIndicator(null);
            clearScrollInterval();
        };
        document.addEventListener('dragend', handleDragEnd);
        return () => document.removeEventListener('dragend', handleDragEnd);
    }, []);

    const handleContextMenu = (e: ContextMenuEvent, id: string, type: 'file' | 'folder') => {
        e.preventDefault?.();
        e.stopPropagation?.();
        lastContextMenuOpenTimeRef.current = Date.now();
        setContextMenu({ x: e.clientX, y: e.clientY, id, type });
    };

    const storedName = typeof window !== 'undefined' ? (localStorage.getItem('tide_user_name') || sessionStorage.getItem('tide_user_name')) : null;
    const emailPrefix = (userProfile?.email || '').split('@')[0];
    const validUsername = userProfile?.username && userProfile.username !== emailPrefix ? userProfile.username : null;

    const handleImport = (targetFolderId: string | null = null) => actions.handleImport(onFileSelect, targetFolderId);
    const handleExport = (itemId: string, format: 'bundle' | 'markdown') => actions.handleExport(files, itemId, format);
    const handleCopyToMyNotes = (file: DecryptedFile) => actions.handleCopyToMyNotes(file, onFileSelect, setContextMenu, setToastMessage);
    const isChristmas = useIsChristmasTheme();
    const prefersReduced = useReducedMotion();

    return (
        <div
            className="w-full h-full flex flex-col shrink-0 relative z-[100] overflow-visible"
            onContextMenu={(e) => {
                if (e.defaultPrevented) return;
                e.preventDefault();
                lastContextMenuOpenTimeRef.current = Date.now();
                setSidebarContextMenu({ x: e.clientX, y: e.clientY });
            }}
        >
            {setIsAvatarMenuOpen && avatarMenuRef && (
                <div className={`flex items-center transition-[padding] duration-200 ${railCollapsed ? 'justify-center px-2 pt-4 pb-1' : 'gap-2.5 px-3 pt-5 pb-1'}`}>
                    <AvatarMenu
                        userProfile={userProfile}
                        myId={myId}
                        isOpen={isAvatarMenuOpen}
                        setOpen={setIsAvatarMenuOpen}
                        menuRef={avatarMenuRef}
                        onOpenMail={() => onTabSelect?.('mail', 'mail')}
                        onOpenSettings={onOpenSettings}
                        onOpenTrash={onOpenTrash}
                        onLogout={onLogout}
                        size={36}
                        placement="left"
                    />
                    <AnimatePresence initial={false}>
                        {!railCollapsed && (
                            <motion.span
                                key="sidebar-username"
                                initial={prefersReduced ? false : { opacity: 0, width: 0 }}
                                animate={{ opacity: 1, width: 'auto' }}
                                exit={prefersReduced ? undefined : { opacity: 0, width: 0 }}
                                transition={{ duration: 0.16, ease: DT.motion.easeOut }}
                                className="min-w-0 truncate whitespace-nowrap text-[14px] font-semibold text-t2-ink"
                            >
                                {validUsername || emailPrefix || 'Profil'}
                            </motion.span>
                        )}
                    </AnimatePresence>
                </div>
            )}
            <div className={`${railCollapsed ? 'mx-auto w-6 my-1.5' : 'mx-3 my-2'} h-px shrink-0 bg-t2-line-soft transition-all duration-200`} role="separator" />
            <AnimatePresence mode="wait" initial={false}>
                {railCollapsed ? (
                    <motion.div
                        key="sidebar-rail-body"
                        initial={prefersReduced ? false : { opacity: 0, x: -6 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={prefersReduced ? undefined : { opacity: 0, x: -6 }}
                        transition={{ duration: 0.16, ease: DT.motion.easeOut }}
                        className="flex flex-1 min-h-0 flex-col"
                    >
                        <SidebarRailView
                            activeTabId={activeTabId}
                            journalFolder={showJournal ? journalFolder : undefined}
                            orderedItems={orderedItems}
                            onOpenHome={onOpenHome}
                            onOpenSocial={() => {
                                clearUnreadMessages();
                                onOpenSocial?.();
                            }}
                            hasSocialNotification={hasSocialNotification}
                            onExpandRail={onExpandRail}
                            onSelectFile={handleProtectedSelect}
                        />
                    </motion.div>
                ) : (
                    <motion.div
                        key="sidebar-full-body"
                        initial={prefersReduced ? false : { opacity: 0, x: -6 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={prefersReduced ? undefined : { opacity: 0, x: -6 }}
                        transition={{ duration: 0.16, ease: DT.motion.easeOut }}
                        className="flex flex-1 min-h-0 flex-col"
                    >
                        <nav aria-label="Bereiche" className={`flex flex-col gap-0.5 px-2 pt-0.5 transition-opacity duration-300 ${isBubbleTraversing ? 'opacity-20 pointer-events-none' : 'opacity-100'}`}>
                            {onOpenHome && (
                                <button
                                    type="button"
                                    onClick={onOpenHome}
                                    aria-current={activeTabId === 'home' ? 'page' : undefined}
                                    className={`flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-1.5 text-left text-[14px] transition-colors cursor-pointer select-none ${
                                        activeTabId === 'home' ? 'bg-t2-sub font-semibold text-t2-ink' : 'text-t2-ink-2 hover:bg-t2-hover'
                                    }`}
                                >
                                    {isChristmas ? (
                                        <GingerbreadHouseIcon size={16} className="shrink-0" />
                                    ) : (
                                        <Home size={16} className="shrink-0 text-t2-ink-3" aria-hidden="true" />
                                    )}
                                    <span className="flex-1 truncate">Home</span>
                                </button>
                            )}
                            {onOpenSocial && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        clearUnreadMessages();
                                        onOpenSocial();
                                    }}
                                    aria-current={activeTabId === 'social' ? 'page' : undefined}
                                    className={`flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-1.5 text-left text-[14px] transition-colors cursor-pointer select-none ${
                                        activeTabId === 'social' ? 'bg-t2-sub font-semibold text-t2-ink' : 'text-t2-ink-2 hover:bg-t2-hover'
                                    }`}
                                >
                                    <span className="relative shrink-0 flex items-center justify-center">
                                        <Users size={16} className={activeTabId === 'social' ? 'text-t2-ink' : 'text-t2-ink-3'} aria-hidden="true" />
                                        {hasSocialNotification && (
                                            <span
                                                className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-black dark:bg-white ring-1 ring-[var(--sidebar-bg)]"
                                                aria-label="Neue Benachrichtigungen"
                                            />
                                        )}
                                    </span>
                                    <span className="flex-1 truncate">Social</span>
                                </button>
                            )}
                        </nav>
                        <div className={`transition-opacity duration-300 ${isBubbleTraversing ? 'opacity-20 pointer-events-none' : 'opacity-100'}`}>
                            <SidebarQuickNotes
                                compact
                                activeTabId={activeTabId}
                                enabledExtensions={enabledExtensions}
                                onOpenSocial={onOpenSocial}
                                onOpenExams={onOpenExams}
                                onCreateFolder={onCreateFolder}
                                onNewNote={onNewNote}
                                onImport={() => handleImport(null)}
                            />
                        </div>
                        <div className="mx-3 my-2 h-px shrink-0 bg-t2-line-soft" role="separator" />
                        {/* Scrollable notes section — flex-based height so RECENT expansion doesn't push content under Smart Island */}
                        <div
                            ref={scrollContainerRef}
                            className="overflow-y-auto overflow-x-visible px-2 no-scrollbar overscroll-contain"
                            style={{
                                flex: '1 1 0',
                                minHeight: 0,
                                paddingBottom: '32px',
                                touchAction: 'pan-y',
                                overscrollBehavior: 'contain',
                                WebkitOverflowScrolling: 'touch',
                            }}
                            onDragOver={(e) => {
                                e.preventDefault();
                                e.dataTransfer.dropEffect = 'move';
                                const container = scrollContainerRef.current;
                                if (!container) return;
                                const rect = container.getBoundingClientRect();
                                const ZONE = 60;
                                const SPEED = 6;
                                if (e.clientY < rect.top + ZONE) {
                                    if (scrollIntervalRef.current === null) {
                                        scrollIntervalRef.current = setInterval(() => container.scrollBy(0, -SPEED), 16);
                                    }
                                } else if (e.clientY > rect.bottom - ZONE) {
                                    if (scrollIntervalRef.current === null) {
                                        scrollIntervalRef.current = setInterval(() => container.scrollBy(0, SPEED), 16);
                                    }
                                } else {
                                    clearScrollInterval();
                                }
                            }}
                            onDragLeave={(e) => {
                                const container = scrollContainerRef.current;
                                if (!container) return;
                                const rect = container.getBoundingClientRect();
                                if (e.clientY < rect.top || e.clientY > rect.bottom || e.clientX < rect.left || e.clientX > rect.right) {
                                    clearScrollInterval();
                                }
                            }}
                            onDrop={(e) => {
                                clearScrollInterval();
                                e.preventDefault();
                                const id = e.dataTransfer.getData("text/plain");
                                if (id && e.target === e.currentTarget) {
                                    onMoveItem?.(id, null);
                                }
                                setDropIndicator(null);
                            }}
                        >
                            <SidebarNavTree
                                files={sidebarFiles}
                                journalFolder={showJournal ? journalFolder : undefined}
                                onDeleteNote={onDeleteNote}
                                onRenameNote={onRenameNote}
                                onToggleVisibility={onToggleVisibility}
                                onShare={onShare}
                                editingFileId={editingFileId}
                                onRenameSubmit={onRenameSubmit}
                                onCreateFolder={onCreateFolder}
                                onMoveItem={onMoveItem}
                                hiddenThemeIds={hiddenThemeIds}
                                onToggleThemeVisibility={onToggleThemeVisibility}
                                enabledExtensions={enabledExtensions}
                                activeTabId={activeTabId}
                                openTabs={openTabs}
                                myId={myId}
                                sharedWithMeItems={sharedWithMeItems}
                                pendingShareCount={pendingShareCount}
                                isSharedFolderOpen={isSharedFolderOpen}
                                setIsSharedFolderOpen={setIsSharedFolderOpen}
                                orderedItems={orderedItems}
                                dropIndicator={dropIndicator}
                                setDropIndicator={setDropIndicator}
                                orderedNoteIds={orderedNoteIds}
                                setOrderedNoteIds={setOrderedNoteIds}
                                handleReorder={handleReorder}
                                handleProtectedSelect={handleProtectedSelect}
                                handleContextMenu={handleContextMenu}
                            />
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Smart Island: Quadrat in der Seitenleiste, die Karte wächst per Portal darüber hinaus */}
            {navigationMode !== 'folders' && (
                <>
                    <div className={`${railCollapsed ? 'mx-auto w-6' : 'mx-3'} h-px shrink-0 bg-t2-line-soft transition-all duration-200`} role="separator" />
                    <SidebarIsland
                        selectedDate={selectedDate}
                        onSelect={onDateSelect}
                        compact={railCollapsed}
                        onHoverChange={onIslandHoverChange}
                    />
                </>
            )}

            <SidebarContextMenu
                files={files}
                onNewNote={onNewNote}
                onCreateFolder={onCreateFolder}
                onShare={onShare}
                onDeleteNote={onDeleteNote}
                onRenameNote={onRenameNote}
                onMoveItem={onMoveItem}
                contextMenu={contextMenu}
                setContextMenu={setContextMenu}
                sidebarContextMenu={sidebarContextMenu}
                setSidebarContextMenu={setSidebarContextMenu}
                myId={myId}
                handleOpenSecuritySettings={handleOpenSecuritySettings}
                handleExport={handleExport}
                handleImport={handleImport}
                handleCopyToMyNotes={handleCopyToMyNotes}
            />

            {securityModalItem && (
                <SecuritySettingsModal
                    isOpen={!!securityModalItem}
                    onClose={() => setSecurityModalItem(null)}
                    item={securityModalItem}
                    userEmail={userProfile?.email}
                    onSaveSettings={handleSaveSecuritySettings}
                />
            )}

            {toastMessage && (
                <div className="fixed bottom-6 right-6 z-[300] bg-t2-ink text-t2-bg px-4 py-3 rounded-xl shadow-2xl border border-t2-ink-3 text-xs sm:text-sm flex items-center gap-2.5 animate-in fade-in slide-in-from-bottom-2 duration-200 pointer-events-none">
                    <Check size={16} className="text-emerald-400 shrink-0" />
                    <span className="font-medium">{toastMessage}</span>
                </div>
            )}

            <style jsx>{`
                .no-scrollbar::-webkit-scrollbar { display: none; }
                .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
            `}</style>
        </div>
    );
}
