"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { useShallow } from "zustand/react/shallow";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { Editor as TipTapEditor, JSONContent } from "@tiptap/react";
import { apiFetch } from "@/lib/api";
import { useDataStore } from "@/store/useDataStore";
import { useActiveNoteStore } from "@/store/activeNoteStore";
import { useIslandActionsStore } from "@/store/useIslandActionsStore";
import { useIslandStore } from "@/components/extensions/smart_island/useIslandStore";
import type { TextWidgetElement } from "@/types/canvas";
import { useStyleFile } from "@/components/Canvas/useStyleFile";
import { useDateDetection, type DateDetectionMode } from "@/hooks/useDateDetection";
import { useProductivityStats } from "@/hooks/useProductivityStats";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { useTextCollector } from "@/hooks/useTextCollector";
import { useTouchContextMenu } from "@/hooks/useTouchContextMenu";
import { useMobileConnectionSync } from "@/hooks/useMobileConnectionSync";
import { useGlobalShortcuts } from "@/hooks/useGlobalShortcuts";
import { useSplitViewDrag } from "@/hooks/useSplitViewDrag";
import { useAutoSaveSync } from "@/hooks/useAutoSaveSync";
import Sidebar from "@/components/Layout/Sidebar";
import { ChristmasViewportEffects } from "@/components/Theme/ChristmasDecorations";
import WorkspaceTimeTracker from "@/components/Layout/WorkspaceTimeTracker";
import MobileLayout from "@/components/Layout/MobileLayout";
import { AndroidBridgeSync } from "@/components/Layout/AndroidBridgeSync";
import { filterFilesBySafe } from "@/components/Layout/sidebar/SidebarFiles";
import { DashboardDesktopContent, type DashboardCollaborator, type DashboardDesktopContentProps } from "@/components/Dashboard/DashboardDesktopContent";
import { DashboardModals } from "@/components/Dashboard/DashboardModals";
import { DialogHost } from "@/components/Dialogs/DialogHost";
import { NoteLockPanel, useNoteIsLocked } from "@/components/Security/NoteLockPanel";
import type {
    CalendarEvent, CalendarViewMode, DecryptedFile, DeleteConfirmState, DeleteErrorState,
    NoteSecurityModalItem, SaveStatus, ShareModalFile, Tab,
} from "@/components/Dashboard/types";
import { useSessionRestore } from "@/hooks/dashboard/useSessionRestore";
import { useFolderAndGroupActions } from "@/hooks/dashboard/useFolderAndGroupActions";
import { useFileActions } from "@/hooks/dashboard/useFileActions";
import { useCalendarActions } from "@/hooks/dashboard/useCalendarActions";
import { useTagCalendarView, useTagsWiring } from "@/hooks/dashboard/useTagsWiring";
import { TagCreateProvider } from "@/components/Tags/useTagCreate";
import { useWorkspaceTabs, type SwitchTabFn } from "@/hooks/dashboard/useWorkspaceTabs";
import { useTaskCalendarSync } from "@/hooks/dashboard/useTaskCalendarSync";
import { useDashboardListeners } from "@/hooks/dashboard/useDashboardListeners";

const Editor = dynamic(() => import("@/components/Editor"), {
    ssr: false, loading: () => <div className="min-h-[500px] w-full animate-pulse bg-t2-sub rounded-lg" />,
});
const CanvasNoteEditor = dynamic(() => import("@/components/Canvas/CanvasNoteEditor"), { ssr: false });
const SocialHub = dynamic(() => import("@/components/Social/SocialHub"), { ssr: false });
const ProfilePage = dynamic(() => import("@/components/Profile/ProfilePage"), { ssr: false });

interface ExtendedDecryptedFile extends DecryptedFile {
    isShared?: boolean;
    access_keys?: string | Record<string, unknown>;
    permission?: string;
}

import { clearMentionShares } from "@/store/useMentionShareStore";
import { ensureJournalSynced } from "@/lib/journalManager";
const RAIL_WIDTH = 56;
import { handleSignOut } from "@/components/Layout/sidebar/SidebarUserMenu";
import { useBackLayer } from "@/lib/useBackLayer";

function getInitialTabs(): Tab[] {
    const initial: Tab[] = [{ id: "calendar", title: "Calendar", type: "calendar" }];
    if (typeof window !== "undefined") {
        try {
            if (localStorage.getItem("tide_navigation_mode") === "folders") {
                initial.push({ id: "folders", title: "Notizen", type: "folders" });
            }
        } catch { /* Ignore storage access errors */ }
    }
    return initial;
}

export default function Dashboard() {
    useTouchContextMenu();
    const router = useRouter();
    const [isMobile, setIsMobile] = useState(false);
    // Mobile has no profile tab: a contact chip / social hub opens the profile as a full-screen overlay
    const [mobileProfileId, setMobileProfileId] = useState<string | null>(null);
    // Back gesture / hardware back closes the overlay (shared back-layer stack, see lib/useBackLayer)
    useBackLayer(!!mobileProfileId, () => setMobileProfileId(null));
    useEffect(() => {
        const checkMobile = () => setIsMobile(window.innerWidth < 768);
        checkMobile();
        window.addEventListener("resize", checkMobile);
        return () => window.removeEventListener("resize", checkMobile);
    }, []);

    const [openTabs, setOpenTabs] = useState<Tab[]>(getInitialTabs);
    // The Home page is the landing view; it is not a tab in the tab bar (like Social and Trash).
    const [activeTabId, setActiveTabId] = useState<string>("home");
    const { width: sidebarWidth, isCollapsed: isSidebarCollapsed, toggleCollapse: toggleSidebarCollapse, startDragging: startSidebarDrag } =
        useSplitViewDrag({ defaultWidth: 256, minWidth: 200, maxWidth: 400, storageKey: "tide_sidebar_width", breakpoint: 1024 });
    const isSidebarOpen = !isSidebarCollapsed;
    // While the mail page is open the sidebar becomes an icon rail (hover expands it), so mail gets the room.
    const [railHover, setRailHover] = useState(false);
    const railMode = activeTabId === "mail" && isSidebarOpen;
    const prefersReducedMotion = useReducedMotion();
    const railTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const isRailHoveredRef = useRef(false);
    const isIslandHoveredRef = useRef(false);

    const clearRailTimer = useCallback(() => {
        if (railTimerRef.current !== null) {
            clearTimeout(railTimerRef.current);
            railTimerRef.current = null;
        }
    }, []);

    const scheduleRailOpen = useCallback(() => {
        clearRailTimer();
        railTimerRef.current = setTimeout(() => setRailHover(true), 55);
    }, [clearRailTimer]);

    const scheduleRailClose = useCallback(() => {
        clearRailTimer();
        railTimerRef.current = setTimeout(() => {
            if (!isRailHoveredRef.current && !isIslandHoveredRef.current) {
                setRailHover(false);
            }
        }, 220);
    }, [clearRailTimer]);

    const handleIslandHoverChange = useCallback(
        (hovering: boolean) => {
            isIslandHoveredRef.current = hovering;
            if (!railMode) return;
            if (hovering) {
                clearRailTimer();
            } else if (!isRailHoveredRef.current) {
                scheduleRailClose();
            }
        },
        [railMode, clearRailTimer, scheduleRailClose],
    );

    useEffect(() => {
        if (!railMode) {
            clearRailTimer();
            isRailHoveredRef.current = false;
            isIslandHoveredRef.current = false;
            setRailHover(false);
        }
    }, [railMode, clearRailTimer]);

    useEffect(() => () => clearRailTimer(), [clearRailTimer]);

    const [showBackups, setShowBackups] = useState(false);
    const [deleteConfirm, setDeleteConfirm] = useState<DeleteConfirmState | null>(null);
    const [deleteError, setDeleteError] = useState<DeleteErrorState | null>(null);
    const [isSearching, setIsSearching] = useState(false);
    const [noteSecurityModalItem, setNoteSecurityModalItem] = useState<NoteSecurityModalItem | null>(null);
    const [shareModalFile, setShareModalFile] = useState<ShareModalFile | null>(null);
    const [activeCollaborators, setActiveCollaborators] = useState<DashboardCollaborator[]>([]);
    const [editorInstance, setEditorInstance] = useState<TipTapEditor | null>(null);
    const [editorVersion, setEditorVersion] = useState(0);
    const [editingFileId, setEditingFileId] = useState<string | null>(null);
    const [hiddenThemeIds, setHiddenThemeIds] = useState<string[]>([]);
    const [isAvatarMenuOpen, setIsAvatarMenuOpen] = useState(false);
    const avatarMenuRef = useRef<HTMLDivElement>(null);
    const [calendarDate, setCalendarDate] = useState<Date>(() => new Date());
    const [calendarViewMode, setCalendarViewMode] = useState<CalendarViewMode>("week");
    const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
    const [scheduleInitialStart, setScheduleInitialStart] = useState<Date | null>(null);
    const [activeEventId, setActiveEventId] = useState<string | null>(null);
    const [selectedTodoId, setSelectedTodoId] = useState<string | null>(null);
    const [, setMinimizedEventIds] = useState<string[]>([]);
    const syncingTaskIdsRef = useRef<Set<string>>(new Set());
    const mobileRenameTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [deletedBlockIds, setDeletedBlockIds] = useState<string[]>([]);
    const [pendingBindBlockId, setPendingBindBlockId] = useState<string | null>(null);
    const [isLinkingMode, setIsLinkingMode] = useState(false);
    const [activeLinkBlockId, setActiveLinkBlockId] = useState<string | null>(null);
    const [hoveredElementId, setHoveredElementId] = useState<string | null>(null);
    const [hoveredBlockId, setHoveredBlockId] = useState<string | null>(null);
    const [calendarDropActive, setCalendarDropActive] = useState(false);
    const [draggedText, setDraggedText] = useState<string | null>(null);

    const {
        notes: storeFiles, events: storeEvents, tasks: storeTasks, setKeys, fetchDirectory,
        loadedDirectories, enabledExtensions, setEnabledExtensions, noteLayout, setNoteLayout,
        isSettingsModalOpen, setSettingsModalOpen, navigationMode, updateTask, setEvents, activeSafes,
    } = useDataStore(useShallow((s) => ({
        notes: s.notes, events: s.events, tasks: s.tasks, setKeys: s.setKeys, fetchDirectory: s.fetchDirectory,
        loadedDirectories: s.loadedDirectories, enabledExtensions: s.enabledExtensions,
        setEnabledExtensions: s.setEnabledExtensions, noteLayout: s.noteLayout, setNoteLayout: s.setNoteLayout,
        isSettingsModalOpen: s.isSettingsModalOpen, setSettingsModalOpen: s.setSettingsModalOpen,
        navigationMode: s.navigationMode, updateTask: s.updateTask, setEvents: s.setEvents, activeSafes: s.activeSafes,
    })));
    const { push: islandPush, setIdlePayload } = useIslandStore();

    const shouldShowSidebar = isSidebarOpen && navigationMode !== "folders";
    const files = storeFiles as unknown as ExtendedDecryptedFile[];
    const events = storeEvents as unknown as CalendarEvent[];

    // Bridge ref so useSessionRestore can trigger editor actions declared after it
    const editorActionsRef = useRef<{
        setEditorContent: (content: unknown) => void;
        setActiveFileKey: (key: CryptoKey | null) => void;
        setFileName: (name: string) => void;
        loadNoteContent: (id: string, title?: string) => Promise<void> | void;
    } | null>(null);

    const { myId, privateKey, publicKey, userProfile, isRestored, status } = useSessionRestore({
        setKeys, fetchDirectory, setOpenTabs, setActiveTabId, setCalendarDate, setCalendarViewMode,
        setEditorContent: (content) => editorActionsRef.current?.setEditorContent(content),
        setActiveFileKey: (key) => editorActionsRef.current?.setActiveFileKey(key),
        setFileName: (name) => editorActionsRef.current?.setFileName(name),
        loadNoteContent: (id, title) => editorActionsRef.current?.loadNoteContent(id, title),
    });

    const activeTabIdStr = typeof activeTabId === "string" ? activeTabId : String(activeTabId || "calendar");
    const activeNoteId =
        activeTabIdStr !== "home" && activeTabIdStr !== "calendar" && activeTabIdStr !== "todos" && activeTabIdStr !== "messages" &&
        activeTabIdStr !== "folders" && !activeTabIdStr.startsWith("chat-") ? activeTabIdStr : null;

    const { mobileThemes, filteredCalendarEvents } = useTagCalendarView(files, events, hiddenThemeIds);
    const safeFilteredFiles = useMemo(() => filterFilesBySafe(files, activeSafes), [files, activeSafes]);
    const sidebarFiles = useMemo(
        () => (files ? files.filter((f) => !f.isGroup && !(f.title || "").startsWith(".")) : []),
        [files]
    );

    const canvasSidecar = useStyleFile({ noteId: activeNoteId, userId: myId, privateKey, publicKey });
    const handleEditorReady = useCallback((ed: unknown) => {
        setTimeout(() => setEditorInstance(ed as TipTapEditor | null), 0);
    }, []);
    const switchTabRef = useRef<SwitchTabFn | null>(null);
    const handleAutoSaveSwitchTab = useCallback((...args: Parameters<SwitchTabFn>) => switchTabRef.current?.(...args), []);

    const {
        saveStatus, setSaveStatus, isLoadingContent, activeFileKey, setActiveFileKey,
        editorContent, setEditorContent, canvasNoteData, setCanvasNoteData, fileName, setFileName,
        userHasTypedRef, initialContentRef, handleEditorChange, triggerSave, performSave, loadNoteContent,
    } = useAutoSaveSync({
        activeNoteId, openTabs, setOpenTabs, setEditorVersion, privateKey, publicKey, myId,
        files, events, switchTab: handleAutoSaveSwitchTab,
    });
    editorActionsRef.current = {
        setEditorContent, setActiveFileKey, setFileName,
        loadNoteContent: (id, title) => loadNoteContent(id, title ?? ""),
    };

    const {
        handleCreateFolder, handleCreateEventGroup, handleUpdateEventGroup, handleMoveFileToFolder,
        handleUpdateFolderColor, handleCreateFolderCentral, handleMoveFile, handleToggleThemeVisibility,
    } = useFolderAndGroupActions({ privateKey, publicKey, files, setEditingFileId, setHiddenThemeIds });

    const {
        handleEventCreate, handleScheduleApply, handleEventUpdate, handleEventRename,
        handleEventSave, handleDeleteEvent,
    } = useCalendarActions({
        publicKey, privateKey, myId, events: storeEvents, setEvents, setActiveEventId,
        scheduleInitialStart, syncingTaskIdsRef, updateTask, handleCreateEventGroup,
    });

    const { createTagForContext } = useTagsWiring({
        privateKey, publicKey, myId, storeFiles, events, tasks: storeTasks, loadedDirectories,
        handleCreateEventGroup, handleEventSave, updateTask,
    });

    const {
        handleNewNote, handleNewCanvasNote, switchTab, handleFileSelect, handleLogout, handleDateSelect,
        handleToggleTodos, handleTabSelect, handleTabClose, handleMagicLinkClick, handleOpenMessages,
        handleChatSelect, handleRestoreBackup,
    } = useWorkspaceTabs({
        openTabs, setOpenTabs, activeTabId, setActiveTabId, activeNoteId, files, navigationMode, router,
        setCalendarDate, setActiveEventId, setShowBackups, editorInstance, editorContent, setEditorContent,
        canvasNoteData, setCanvasNoteData, fileName, setFileName, activeFileKey, setActiveFileKey,
        saveStatus, setSaveStatus,
        setActiveCollaborators: (users) => setActiveCollaborators(users as DashboardCollaborator[]),
        initialContentRef, userHasTypedRef, switchTabRef, triggerSave, loadNoteContent, handleEditorChange,
    });

    const {
        handleDeleteNote, executeDeleteNote, handleRenameNote, submitRename,
        handleToggleVisibility, handleShare, performShare, handleSaveNoteSecuritySettings,
    } = useFileActions({
        files, events, activeTabId, myId, privateKey, publicKey, deleteConfirm, setDeleteConfirm,
        setDeleteError, setEditingFileId, setOpenTabs, setFileName, setSaveStatus, shareModalFile,
        setShareModalFile, noteSecurityModalItem, handleTabClose, fetchDirectory,
    });

    useTaskCalendarSync({
        tasks: storeTasks, events: storeEvents, privateKey, publicKey, loadedDirectories,
        syncingTaskIdsRef, handleEventCreate, handleEventSave,
    });

    const { handleBlocksDeleted } = useDashboardListeners({
        privateKey, publicKey, myId, isRestored, activeNoteId, fileName, setFileName, openTabs,
        setOpenTabs, activeTabId, setActiveTabId, noteLayout, calendarDate, setCalendarDate,
        calendarViewMode, setCalendarViewMode, setActiveEventId, storeFiles, files, events, tasks: storeTasks, enabledExtensions, editorInstance,
        setDraggedText, setCalendarDropActive, setDeletedBlockIds, setPendingBindBlockId, setKeys,
        fetchDirectory, loadNoteContent, handleFileSelect, switchTab, switchTabRef, handleNewNote,
        islandPush, setIdlePayload,
        onOpenProfileOverlay: isMobile ? (userId) => setMobileProfileId(userId) : undefined,
    });

    const noteIsLocked = useNoteIsLocked(activeNoteId);
    useRealtimeSync({ myId, activeNoteId, fileName, isLoadingContent, editorContent, privateKey });
    useMobileConnectionSync(events);
    useTextCollector({ enabledExtensions, setOpenTabs, setActiveTabId });
    useProductivityStats();

    useGlobalShortcuts({
        onNewNote: () => handleNewNote(),
        onSave: () => { if (activeNoteId && editorContent) triggerSave(activeNoteId, activeFileKey, editorContent); },
        onToggleSidebar: toggleSidebarCollapse,
        onOpenSearch: () => setIsSearching(true),
        onToggleTodos: () => handleToggleTodos(),
        onOpenCalendar: () => handleTabSelect("calendar", "calendar"),
        onCloseModals: () => {
            setIsSearching(false); setSettingsModalOpen(false); setScheduleModalOpen(false);
            setShowBackups(false); setDeleteConfirm(null);
            setShareModalFile(null); setNoteSecurityModalItem(null);
        },
    });

    const dateDetectionEnabled = enabledExtensions.includes("smart_date_detection");
    const dateDetectionMode: DateDetectionMode =
        typeof window !== "undefined" && localStorage.getItem("tide_date_detection_mode") === "manual" ? "manual" : "auto";
    useDateDetection({
        editor: editorInstance, enabled: dateDetectionEnabled && !!activeNoteId, mode: dateDetectionMode,
        onAcceptSuggestion: async ({ title, start, end, blockId }) => {
            const newId = await handleEventCreate(start, end, false, { title });
            if (!newId || !editorInstance) return;
            try {
                const { state } = editorInstance;
                let insertPos: number | null = null;
                state.doc.descendants((node: ProseMirrorNode, pos: number) => {
                    if ((node.attrs as Record<string, unknown> | undefined)?.blockId === blockId) {
                        insertPos = pos + node.nodeSize - 1;
                        return false;
                    }
                    return true;
                });
                editorInstance.chain().insertContentAt(insertPos ?? state.doc.content.size - 1, [
                    { type: "text", text: " " }, { type: "calendarEvent", attrs: { eventId: newId } },
                ]).run();
            } catch (err) { console.error("[useDateDetection] Failed to insert mention", err); }
        },
    });

    useEffect(() => {
        if (navigationMode === "folders") {
            setOpenTabs((prev) => {
                if (prev.some((t) => t.id === "folders")) return prev;
                const calIdx = prev.findIndex((t) => t.id === "calendar");
                const next = [...prev];
                next.splice(calIdx !== -1 ? calIdx + 1 : next.length, 0, { id: "folders", title: "Notizen", type: "folders" });
                return next;
            });
        } else if (navigationMode === "sidebar") {
            setOpenTabs((prev) => prev.filter((t) => t.id !== "folders"));
            setActiveTabId((cur) => (cur === "folders" ? "calendar" : cur));
        }
    }, [navigationMode]);

    useEffect(() => {
        const handleClick = (e: MouseEvent) => {
            if (avatarMenuRef.current && !avatarMenuRef.current.contains(e.target as Node)) setIsAvatarMenuOpen(false);
        };
        document.addEventListener("mousedown", handleClick);
        return () => { document.removeEventListener("mousedown", handleClick); };
    }, []);

    useEffect(() => {
        const handleSelectTodo = (e: Event) => {
            const detail = (e as CustomEvent<{ id?: string; taskId?: string }>).detail;
            const nextId = detail?.id ?? detail?.taskId ?? null;
            if (nextId) setSelectedTodoId(nextId);
        };
        window.addEventListener("tide:select-todo", handleSelectTodo);
        return () => window.removeEventListener("tide:select-todo", handleSelectTodo);
    }, []);

    const loadedRoot = useDataStore((s) => s.loadedDirectories.has("root"));
    useEffect(() => {
        if (!myId || !publicKey || !loadedRoot) return;
        void ensureJournalSynced();
        const onFocus = () => { void ensureJournalSynced(); };
        window.addEventListener("focus", onFocus);
        return () => window.removeEventListener("focus", onFocus);
    }, [myId, publicKey, loadedRoot]);

    const handleEventCreateRef = useRef(handleEventCreate);
    handleEventCreateRef.current = handleEventCreate;
    const handleMagicLinkClickRef = useRef(handleMagicLinkClick);
    handleMagicLinkClickRef.current = handleMagicLinkClick;
    useEffect(() => {
        useIslandActionsStore.getState().register({
            createEvent: (start, end, title) => handleEventCreateRef.current(start, end, false, { title }),
            editEvent: (start) => { setScheduleInitialStart(start); setScheduleModalOpen(true); },
            openItem: (target) => { void handleMagicLinkClickRef.current(target); },
        });
        const onCollectorCreate = (e: Event) => {
            const { title, start, end } = (e as CustomEvent<{ title: string; start: string; end: string }>).detail;
            void handleEventCreateRef.current(new Date(start), new Date(end), false, { title });
        };
        window.addEventListener("tide:collector-create-event", onCollectorCreate);
        return () => {
            useIslandActionsStore.getState().unregister();
            window.removeEventListener("tide:collector-create-event", onCollectorCreate);
        };
    }, []);

    const handleToggleExtension = async (extensionId: string, enabled: boolean) => {
        setEnabledExtensions((prev) => {
            const next = enabled ? [...prev, extensionId] : prev.filter((e) => e !== extensionId);
            localStorage.setItem("tide_enabled_extensions", JSON.stringify(next));
            return next;
        });
        if (!enabled) {
            if (activeTabId === `ext_${extensionId}`) setActiveTabId("calendar");
            setOpenTabs((prev) => prev.filter((t) => t.id !== `ext_${extensionId}`));
        }
        try {
            await apiFetch("/api/v1/user/extensions", {
                method: "PUT", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ extension: extensionId, enabled }),
            });
        } catch (e) { console.error("Failed to toggle extension", e); }
    };

    if (status === "loading") {
        return (
            <div className="flex flex-col items-center justify-center h-screen bg-t2-surface gap-4">
                <div className="relative w-8 h-8">
                    <div className="absolute inset-0 rounded-full border-2 border-t2-line-soft" />
                    <div className="absolute inset-0 rounded-full border-2 border-t-t2-ink animate-spin" />
                </div>
                <span className="text-[11px] font-semibold text-t2-ink-3 tracking-[0.3em] uppercase">tide</span>
            </div>
        );
    }

    const activeFile = files.find((f) => f.id === activeNoteId);
    const isSharedMobileNote = Boolean(
        activeFile && (activeFile.isShared || (activeFile.owner_id && activeFile.owner_id !== myId) ||
            (activeFile.share_status && activeFile.share_status !== "owner") || (() => {
                try {
                    const keys = typeof activeFile.access_keys === "string"
                        ? (JSON.parse(activeFile.access_keys) as Record<string, unknown>) : activeFile.access_keys;
                    return Boolean(keys && typeof keys === "object" && Object.keys(keys).length > 1);
                } catch { return false; }
            })())
    );
    const loadingBox = (
        <div className="flex-1 flex flex-col items-center justify-center text-t2-ink-3 h-[50vh] mt-20">
            <span className="font-medium text-sm">Lade...</span>
        </div>
    );
    const mobileEditorElement = activeFile?.type === "canvas" && !noteIsLocked ? (
        canvasNoteData === null ? loadingBox : (
            <div className="flex-1 h-full overflow-hidden">
                <CanvasNoteEditor key={activeNoteId || ""} noteId={activeNoteId || ""} initialData={canvasNoteData}
                    publicKey={publicKey} privateKey={privateKey} userId={myId}
                    onChange={(data) => { setCanvasNoteData(data); setSaveStatus("unsaved"); }} />
            </div>
        )
    ) : noteIsLocked ? (
        <NoteLockPanel noteId={activeNoteId} userEmail={userProfile?.email} />
    ) : editorContent === null ? loadingBox : (
        <Editor key={activeTabId} isShared={isSharedMobileNote} initialContent={editorContent} dek={activeFileKey}
            keyEpoch={useActiveNoteStore.getState().keyEpoch || 1} editable={activeFile?.permission !== "view"}
            onEditorReady={handleEditorReady} onChange={handleEditorChange} onLinkClick={handleMagicLinkClick}
            onForceSave={(json) => {
                if (activeNoteId && activeFile) {
                    setSaveStatus("saving");
                    performSave(json, activeNoteId, activeFileKey, activeFile.visibility)
                        .then(() => setSaveStatus("saved")).catch(() => setSaveStatus("unsaved"));
                }
            }}
            onActiveUsersChange={(users: DashboardCollaborator[]) => {
                const currentMyId = myId || useDataStore.getState().myId;
                setActiveCollaborators(currentMyId ? users.filter((u) => u.id !== currentMyId) : []);
            }}
            userProfile={userProfile} myId={myId} onBlocksDeleted={handleBlocksDeleted}
            onPopOut={(text, anchorBlockId) => canvasSidecar.addElement({
                id: crypto.randomUUID(), type: "text-widget", anchorBlockId,
                offsetX: 24, offsetY: 0, content: text, backgroundColor: "transparent",
            } satisfies TextWidgetElement)}
            onConnectImage={(blockId) => setPendingBindBlockId(blockId)} onBlockHover={setHoveredBlockId}
            onAbortLinking={() => { if (isLinkingMode) { setIsLinkingMode(false); setActiveLinkBlockId(null); } }}
            activeTabId={activeTabId} onReturnToTab={(tabId) => setActiveTabId(tabId)} />
    );

    // Same flow as the sidebar's sign-out: server logout, keys, queue, offline mirror, session data.
    const handleAvatarLogout = () => {
        setIsAvatarMenuOpen(false);
        clearMentionShares();
        void handleSignOut();
    };

    // Mobile title field: the visible title follows every keystroke, the rename itself is saved shortly after typing stops.
    const handleMobileNoteRename = (id: string, title: string) => {
        if (mobileRenameTimerRef.current) clearTimeout(mobileRenameTimerRef.current);
        if (id !== activeNoteId) { void submitRename(id, title, true); return; }
        setFileName(title);
        setSaveStatus("unsaved");
        setOpenTabs((prev) => prev.map((t) => (t.id === id ? { ...t, title } : t)));
        mobileRenameTimerRef.current = setTimeout(() => { void submitRename(id, title, true); }, 600);
    };

    const desktopContentProps: DashboardDesktopContentProps = {
        isSidebarOpen, toggleSidebarCollapse, openTabs, setOpenTabs, activeTabId, setActiveTabId,
        handleTabSelect, handleTabClose, handleNewNote, switchTab, userProfile, myId, privateKey, publicKey,
        isAvatarMenuOpen, setIsAvatarMenuOpen, avatarMenuRef, navigationMode, enabledExtensions,
        setSettingsModalOpen, selectedTodoId, handleToggleTodos, calendarDate, handleDateSelect,
        calendarViewMode, setCalendarViewMode, filteredCalendarEvents, events, activeEventId, setActiveEventId,
        setMinimizedEventIds, calendarDropActive, setCalendarDropActive, draggedText, setDraggedText,
        handleEventCreate, handleEventUpdate, handleDeleteEvent, handleEventRename, handleEventSave,
        handleShare, handleScheduleApply, handleCreateEventGroup, files, safeFilteredFiles, handleFileSelect,
        handleCreateFolderCentral, handleMoveFileToFolder, handleUpdateFolderColor, handleDeleteNote,
        activeNoteId, isLoadingContent, noteLayout, canvasSidecar, deletedBlockIds, pendingBindBlockId,
        setPendingBindBlockId, hoveredElementId, setHoveredElementId, isLinkingMode, setIsLinkingMode,
        activeLinkBlockId, setActiveLinkBlockId, hoveredBlockId, setHoveredBlockId, editorInstance,
        editorVersion, editorContent, activeCollaborators, setActiveCollaborators, fileName, setFileName,
        saveStatus: saveStatus as SaveStatus, setSaveStatus, submitRename, showBackups, setShowBackups,
        handleRestoreBackup, setNoteSecurityModalItem, canvasNoteData, setCanvasNoteData, handleEditorReady,
        handleEditorChange, activeFileKey, performSave, handleBlocksDeleted,
        handleMagicLinkClick: (target) => {
            if (target.id) return handleMagicLinkClick({ id: target.id, type: target.type || "file", title: target.title });
        },
    };

    return (
        <TagCreateProvider create={createTagForContext}>
        <div className="flex h-[100dvh] w-full bg-[var(--background)] text-foreground overflow-hidden">
            <AndroidBridgeSync />
            <ChristmasViewportEffects />
            {isMobile ? (
                <MobileLayout events={events} activeNoteId={activeNoteId} activeNoteTitle={fileName}
                    files={safeFilteredFiles.filter((f) => !f.isGroup && !(f.title || "").startsWith(".") && f.type !== "event")}
                    folders={safeFilteredFiles.filter((f) => f.type === "folder" && !f.isGroup)}
                    onNoteSelect={(id: string, title: string) => handleFileSelect(id, title)}
                    onNewNote={() => handleNewNote()}
                    onDeleteNote={(id: string) => handleDeleteNote({ stopPropagation: () => {} } as React.MouseEvent, id)}
                    onNewEvent={(date: Date, endDate?: Date, meta?: import("@/components/Layout/mobile/MobileOverlaysAndModals").NewEventMeta) =>
                        handleEventCreate(date, endDate || new Date(date.getTime() + 3_600_000), Boolean(meta?.allDay), meta || { title: "Neuer Termin" })}
                    onEventClick={(_id: string) => {}}
                    onEventUpdate={(id: string, newStart: Date, newEnd: Date, meta?: { title?: string; color?: string; description?: string }) =>
                        meta ? handleEventSave(id, { ...meta, start: newStart.toISOString(), end: newEnd.toISOString() })
                            : handleEventUpdate(id, newStart, newEnd)}
                    onEventSave={handleEventSave} onEventShare={handleShare} onSetEventPrivate={(id: string, value: boolean) => handleEventSave(id, { private: value }, { strict: true })}
                    onEventDelete={(id: string) => handleDeleteEvent(id)}
                    onTaskComplete={(id: string, completed: boolean) => handleEventSave(id, { is_completed: completed })}
                    socialHubElement={<SocialHub compact={true} onOpenProfile={(userId) => setMobileProfileId(userId)} userProfile={userProfile} privateKey={privateKey}
                        onOpenFile={(fileId, title) => handleFileSelect(fileId, title)}
                        onOpenCalendar={() => window.dispatchEvent(new CustomEvent("mobile_switch_calendar"))} />}
                    userProfile={userProfile} editorElement={mobileEditorElement} onNoteRename={handleMobileNoteRename}
                    themes={mobileThemes} />
            ) : (
                <>
                    <div style={{ width: railMode ? `${RAIL_WIDTH}px` : shouldShowSidebar ? `${sidebarWidth}px` : "0px" }}
                        onMouseEnter={railMode ? () => { isRailHoveredRef.current = true; scheduleRailOpen(); } : undefined}
                        onMouseLeave={railMode ? () => { isRailHoveredRef.current = false; if (!isAvatarMenuOpen) scheduleRailClose(); } : undefined}
                        className={`hidden md:flex flex-col h-full bg-[var(--sidebar-bg)] border-r border-[var(--border-color)] shrink-0 z-[100] transition-[width,opacity] duration-300 ease-in-out relative ${
                            shouldShowSidebar ? "opacity-100 overflow-visible" : "opacity-0 border-r-0 pointer-events-none overflow-hidden"
                        }`}>
                        {/* Mail page: the same sidebar, collapsed in place to a 56px icon rail; hover springs it open over the page. */}
                        <motion.div
                            initial={false}
                            animate={railMode ? { width: railHover ? sidebarWidth : RAIL_WIDTH } : { width: sidebarWidth }}
                            transition={
                                prefersReducedMotion
                                    ? { duration: 0 }
                                    : { type: "spring", stiffness: 360, damping: 30, mass: 0.85 }
                            }
                            className={railMode
                                ? `flex flex-col overflow-hidden bg-[var(--sidebar-bg)] transition-shadow duration-200 ${railHover ? "absolute inset-y-0 left-0 z-[120] shadow-xl border-r border-[var(--border-color)]" : "h-full"}`
                                : "h-full flex flex-col shrink-0"}
                        >
                            <Sidebar userProfile={userProfile || undefined} files={sidebarFiles} onFileSelect={handleFileSelect}
                                onNewNote={handleNewNote} onNewCanvasNote={handleNewCanvasNote} onDeleteNote={handleDeleteNote}
                                onRenameNote={handleRenameNote} onToggleVisibility={handleToggleVisibility} onShare={handleShare}
                                onOpenMessages={handleOpenMessages} onChatSelect={handleChatSelect} editingFileId={editingFileId}
                                onRenameSubmit={submitRename} onCreateFolder={handleCreateFolder} onMoveItem={handleMoveFile}
                                selectedDate={calendarDate} onDateSelect={handleDateSelect} hiddenThemeIds={hiddenThemeIds}
                                onToggleThemeVisibility={handleToggleThemeVisibility}
                                eventGroups={files.filter((f) => f.type === "folder" && f.isGroup)}
                                onCreateEventGroup={handleCreateEventGroup} onUpdateEventGroup={handleUpdateEventGroup}
                                enabledExtensions={enabledExtensions} openTabs={openTabs} activeTabId={activeTabId}
                                onTabSelect={handleTabSelect} onTabClose={handleTabClose} onTabsReorder={setOpenTabs}
                                onOpenCalendar={() => handleTabSelect("calendar", "calendar")} onOpenSocial={() => setActiveTabId("social")}
                                onOpenHome={() => setActiveTabId("home")}
                                onOpenExams={() => handleTabSelect("job_planner", "job_planner")}
                                onOpenStudium={() => handleTabSelect("job_planner", "job_planner")}
                                isAvatarMenuOpen={isAvatarMenuOpen} setIsAvatarMenuOpen={shouldShowSidebar ? setIsAvatarMenuOpen : undefined} avatarMenuRef={avatarMenuRef}
                                onOpenSettings={() => setSettingsModalOpen(true)} onOpenTrash={() => setActiveTabId("trash")}
                                onLogout={handleAvatarLogout}
                                railCollapsed={railMode && !railHover}
                                onExpandRail={() => { clearRailTimer(); setRailHover(true); }}
                                onIslandHoverChange={handleIslandHoverChange} />
                        </motion.div>
                        {shouldShowSidebar && !railMode && (
                            <div onMouseDown={startSidebarDrag} title="Drag to resize sidebar"
                                className="absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-t2-sub active:bg-indigo-500/50 transition-colors z-20" />
                        )}
                    </div>
                    <DashboardDesktopContent {...desktopContentProps} />
                    <WorkspaceTimeTracker />
                </>
            )}
            {isMobile && mobileProfileId && (
                <div className="fixed inset-0 z-[400] bg-[var(--background)] overflow-y-auto overscroll-contain pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]" data-mobile-profile-overlay>
                    <ProfilePage
                        userId={mobileProfileId}
                        onBack={() => setMobileProfileId(null)}
                        onOpenFile={(fileId, title) => {
                            setMobileProfileId(null);
                            window.dispatchEvent(new CustomEvent("mobile_open_note", { detail: { id: fileId, title } }));
                        }}
                        onMessage={() => setMobileProfileId(null)}
                    />
                </div>
            )}

            <DialogHost />
            <DashboardModals
                shareModalFile={shareModalFile} setShareModalFile={setShareModalFile} onShare={performShare} myId={myId}
                noteSecurityModalItem={noteSecurityModalItem} setNoteSecurityModalItem={setNoteSecurityModalItem}
                onSaveSecuritySettings={handleSaveNoteSecuritySettings} isSettingsModalOpen={isSettingsModalOpen}
                setSettingsModalOpen={setSettingsModalOpen} enabledExtensions={enabledExtensions}
                onToggleExtension={handleToggleExtension} userProfile={userProfile} onLogout={handleLogout}
                noteLayout={noteLayout} onSetNoteLayout={setNoteLayout} files={files} hiddenThemeIds={hiddenThemeIds}
                onToggleThemeVisibility={handleToggleThemeVisibility} onUpdateEventGroup={handleUpdateEventGroup}
                onShareGroup={handleShare} onCreateEventGroup={handleCreateEventGroup} onDeleteNote={handleDeleteNote} onEventSave={handleEventSave}
                scheduleModalOpen={scheduleModalOpen} setScheduleModalOpen={setScheduleModalOpen}
                onApplySchedule={handleScheduleApply}
                showBackups={showBackups} setShowBackups={setShowBackups}
                activeNoteId={activeNoteId} editorContent={editorContent as JSONContent | Record<string, unknown> | null}
                onRestoreBackup={handleRestoreBackup} deleteConfirm={deleteConfirm} setDeleteConfirm={setDeleteConfirm}
                onConfirmDelete={executeDeleteNote} deleteError={deleteError} setDeleteError={setDeleteError}
                setOpenTabs={setOpenTabs} activeTabId={activeTabId} onTabClose={handleTabClose}
                isSearching={isSearching} setIsSearching={setIsSearching}
                onSelectSearchResult={(target) => { void handleMagicLinkClick(target); }}
                privateKey={privateKey} publicKey={publicKey}
            />
        </div>
        </TagCreateProvider>
    );
}
