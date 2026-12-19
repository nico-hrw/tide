import type { Tab } from '@/components/Layout/TabList';

export interface DecryptedFile {
    id: string;
    title: string;
    type: string;
    visibility: string;
    parent_id?: string | null;
    color?: string;
    owner_email?: string;
    owner_id?: string;
    effect?: string;
    isGroup?: boolean;
    share_status?: string;
    permission?: string;
    can_reshare?: boolean;
    metadata?: any;
    safe?: string;
    linkedSafes?: string[];
}

export type ContextMenuEvent = React.MouseEvent | {
    clientX: number;
    clientY: number;
    preventDefault?: () => void;
    stopPropagation?: () => void;
};

export interface DropIndicator {
    id: string;
    zone: 'top' | 'middle' | 'bottom';
}

export interface ChatUser {
    id: string;
    public_key: string;
    username?: string;
    email?: string;
}

export interface UserProfile {
    id?: string;
    user_id?: string;
    username: string;
    email: string;
    bio?: string;
    title?: string;
    avatar_seed?: string;
    avatar_salt?: string;
}

export interface SidebarProps {
    files: DecryptedFile[];
    onFileSelect: (fileId: string, title: string) => void;
    onNewNote: (parentId?: string | null) => void;
    onDeleteNote: (e: React.MouseEvent, id: string) => void;
    onRenameNote: (e: React.MouseEvent, id: string, currentTitle: string) => void;
    onToggleVisibility: (e: React.MouseEvent, id: string, currentVisibility: string) => void;
    onShare: (e: React.MouseEvent, id: string) => void;
    onOpenMessages: () => void;
    editingFileId?: string | null;
    onRenameSubmit?: (id: string, newTitle: string) => void;
    onCreateFolder?: (parentId: string | null, color?: string) => void;
    onMoveItem?: (id: string, newParentId: string | null) => void;
    selectedDate?: Date;
    onDateSelect?: (date: Date) => void;
    hiddenThemeIds?: string[];
    onToggleThemeVisibility?: (themeId: string) => void;
    onChatSelect?: (partnerId: string, partnerName: string, partnerEmail: string) => void;
    eventGroups?: DecryptedFile[];
    onCreateEventGroup?: () => void;
    onUpdateEventGroup?: (id: string, updates: any) => void;
    enabledExtensions?: string[];
    onOpenSettings?: () => void;
    userProfile?: UserProfile;
    openTabs?: Tab[];
    activeTabId?: string;
    onTabSelect?: (id: string, type: Tab['type']) => void;
    onTabClose?: (e: React.MouseEvent, id: string) => void;
    onTabsReorder?: (newTabs: Tab[]) => void;
    onOpenCalendar?: () => void;
    /** Studium button: opens the Job & Studium planner. Falls back to the calendar when not set. */
    onOpenStudium?: () => void;
    onOpenSocial?: () => void;
    /** Opens the Home page (greeting, widgets, activity feed). */
    onOpenHome?: () => void;
    onOpenExams?: () => void;
    onNewCanvasNote?: () => void;
    /** Profile picture and account menu at the top of the sidebar. */
    isAvatarMenuOpen?: boolean;
    setIsAvatarMenuOpen?: React.Dispatch<React.SetStateAction<boolean>>;
    avatarMenuRef?: React.RefObject<HTMLDivElement | null>;
    onOpenTrash?: () => void;
    onLogout?: () => void;
    /** Mail tab: render sidebar as compact 56px icon rail. */
    railCollapsed?: boolean;
    /** Programmatically expand the rail overlay (e.g. clicking a folder or plugins). */
    onExpandRail?: () => void;
    /** Notify parent when the portalled Smart Island is hovered so the expanded rail stays open. */
    onIslandHoverChange?: (hovering: boolean) => void;
}
