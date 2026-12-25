import { applyPalette, getStoredPalette, isPalette, PALETTE_STORAGE_KEY } from '@/lib/palette';
import { pushSettingsPatch } from '../../lib/settingsSync';
import type {
    AppLanguage,
    AppPalette,
    AppTheme,
    DataStoreSlice,
    NavigationMode,
    PaperPattern,
    SettingsModalTab,
    SmartIslandState,
    ThemePreference,
    TodoHideDone,
    UiSlice,
} from './types';

const DEFAULT_ENABLED_EXTENSIONS: string[] = [
    'smart_island',
    'smart_date_detection',
    'todos',
    'debug',
    'file_support',
    'varsheet',
    'mail',
];

const HIDDEN_TAGS_KEY = 'tide_hidden_tag_ids';

function loadHiddenTagIds(): string[] {
    if (typeof window === 'undefined') return [];
    try {
        const parsed: unknown = JSON.parse(localStorage.getItem(HIDDEN_TAGS_KEY) || '[]');
        return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
    } catch {
        return [];
    }
}

function applyThemeClass(theme: AppTheme): void {
    if (typeof document === 'undefined') return;
    const cl = document.documentElement.classList;
    if (theme === 'dark') {
        cl.add('dark');
        cl.remove('light-override');
    } else {
        cl.remove('dark');
        cl.add('light-override');
    }
}

function getInitialExtensions(): string[] {
    if (typeof window === 'undefined') return DEFAULT_ENABLED_EXTENSIONS;
    try {
        const stored = localStorage.getItem('tide_enabled_extensions');
        if (!stored) return DEFAULT_ENABLED_EXTENSIONS;
        const parsed = JSON.parse(stored);
        return Array.isArray(parsed)
            ? parsed.filter((id): id is string => typeof id === 'string' && id !== 'job_planner')
            : DEFAULT_ENABLED_EXTENSIONS;
    } catch {
        return DEFAULT_ENABLED_EXTENSIONS;
    }
}

function getInitialTheme(): AppTheme {
    if (typeof window === 'undefined') return 'light';
    const pref = (localStorage.getItem('tide_theme_preference') as ThemePreference | null) || 'system';
    const resolved: AppTheme = pref === 'system'
        ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
        : pref;
    // Apply classes immediately so CSS vars are correct before first paint
    applyThemeClass(resolved);
    return resolved;
}

function getInitialPalette(): AppPalette {
    const palette = getStoredPalette();
    // Applied immediately, like the theme class, so the first paint already has the right colours
    applyPalette(palette);
    return palette;
}

function getInitialThemePreference(): ThemePreference {
    if (typeof window === 'undefined') return 'system';
    return (localStorage.getItem('tide_theme_preference') as ThemePreference | null) || 'system';
}

function getInitialLanguage(): AppLanguage {
    if (typeof window === 'undefined') return 'en';
    const stored = localStorage.getItem('tide_language');
    return stored === 'de' ? 'de' : 'en';
}

function getInitialNavigationMode(): NavigationMode {
    if (typeof window === 'undefined') return 'sidebar';
    const stored = localStorage.getItem('tide_navigation_mode');
    if (stored === 'folders') return 'folders';
    if (stored === 'sidebar') return 'sidebar';

    const isTouch = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
    const isPad = /iPad|Macintosh/i.test(navigator.userAgent) && isTouch;
    const w = window.innerWidth;
    if (isPad || (w >= 768 && w <= 1180 && isTouch)) {
        return 'folders';
    }
    return 'sidebar';
}

function getInitialPaperPattern(): PaperPattern {
    if (typeof window === 'undefined') return 'blanko';
    const stored = localStorage.getItem('tide_paper_pattern') as PaperPattern | null;
    return stored === 'blanko' || stored === 'ruled' || stored === 'grid' ? stored : 'blanko';
}

function getInitialShowPageBreaks(): boolean {
    if (typeof window === 'undefined') return true;
    const stored = localStorage.getItem('tide_show_page_breaks');
    return stored !== null ? stored === 'true' : true;
}

function getInitialHeadingNumbering(): boolean {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('tide_heading_numbering') === 'true';
}

function getInitialHeadingCollapseDefault(): boolean {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('tide_heading_collapse_default') === 'true';
}

function getInitialGraphAnimation(): boolean {
    if (typeof window === 'undefined') return true;
    try { return localStorage.getItem('tide_graph_animation') !== 'false'; } catch { return true; }
}

function getInitialA4SideBorders(): boolean {
    if (typeof window === 'undefined') return true;
    const stored = localStorage.getItem('tide_a4_side_borders');
    return stored !== null ? stored === 'true' : true;
}

const HIDE_DONE_MODES: readonly TodoHideDone[] = ['instant', 'leave', 'delay', 'nextDay', 'never'];

function loadTodoHideDone(): TodoHideDone {
    if (typeof window === 'undefined') return 'instant';
    try {
        const raw = localStorage.getItem('tide_todo_hide_done') as TodoHideDone | null;
        return raw && HIDE_DONE_MODES.includes(raw) ? raw : 'instant';
    } catch {
        return 'instant';
    }
}

/** Boolean setting kept in localStorage; on unless explicitly turned off. */
function readFlag(key: string): boolean {
    if (typeof window === 'undefined') return true;
    try { return localStorage.getItem(key) !== 'false'; } catch { return true; }
}

export const createUiSlice: DataStoreSlice<UiSlice> = (set, get) => ({
    isSettingsModalOpen: false,
    settingsModalTab: 'account',
    isVariablesModalOpen: false,
    smartIslandState: null,
    todoTagFilter: { tagIds: [], untagged: false },
    todoHideDone: loadTodoHideDone(),
    setTodoHideDone: (mode) => {
        try { localStorage.setItem('tide_todo_hide_done', mode); } catch { /* private mode */ }
        set({ todoHideDone: mode });
    },
    setTodoTagFilter: (filter) => set({ todoTagFilter: filter }),
    calendarTagFilter: { tagIds: [], untagged: false },
    setCalendarTagFilter: (filter) => set({ calendarTagFilter: filter }),
    hiddenTagIds: loadHiddenTagIds(),
    toggleHiddenTag: (tagId) => {
        const current = get().hiddenTagIds;
        const next = current.includes(tagId) ? current.filter((id) => id !== tagId) : [...current, tagId];
        try { localStorage.setItem(HIDDEN_TAGS_KEY, JSON.stringify(next)); } catch { /* private mode */ }
        set({ hiddenTagIds: next });
    },
    enabledExtensions: getInitialExtensions(),
    theme: getInitialTheme(),
    themePreference: getInitialThemePreference(),
    appPalette: getInitialPalette(),
    language: getInitialLanguage(),
    navigationMode: getInitialNavigationMode(),
    paperPattern: getInitialPaperPattern(),
    showPageBreaks: getInitialShowPageBreaks(),
    headingNumbering: getInitialHeadingNumbering(),
    showNoteTitle: readFlag('tide_note_show_title'),
    setShowNoteTitle: (on: boolean) => {
        try { localStorage.setItem('tide_note_show_title', String(on)); } catch { /* ignore */ }
        set({ showNoteTitle: on });
    },
    showNoteTags: readFlag('tide_note_show_tags'),
    setShowNoteTags: (on: boolean) => {
        try { localStorage.setItem('tide_note_show_tags', String(on)); } catch { /* ignore */ }
        set({ showNoteTags: on });
    },
    showSidebarJournal:
        typeof window !== 'undefined'
            ? localStorage.getItem('tide_show_sidebar_journal') === 'true'
            : false,
    setShowSidebarJournal: (show: boolean) => {
        try {
            if (typeof window !== 'undefined') {
                localStorage.setItem('tide_show_sidebar_journal', String(show));
            }
        } catch { /* ignore */ }
        set({ showSidebarJournal: show });
        pushSettingsPatch({ appearance: { show_sidebar_journal: show } });
    },
    setHeadingNumbering: (on: boolean) =>
        set(() => {
            if (typeof window !== 'undefined') localStorage.setItem('tide_heading_numbering', String(on));
            pushSettingsPatch({ notes: { heading_numbering: on } });
            return { headingNumbering: on };
        }),
    headingCollapseDefault: getInitialHeadingCollapseDefault(),
    setHeadingCollapseDefault: (on: boolean) =>
        set(() => {
            if (typeof window !== 'undefined') localStorage.setItem('tide_heading_collapse_default', String(on));
            pushSettingsPatch({ notes: { heading_collapse_default: on } });
            return { headingCollapseDefault: on };
        }),
    a4SideBorders: getInitialA4SideBorders(),
    setA4SideBorders: (on: boolean) =>
        set(() => {
            if (typeof window !== 'undefined') localStorage.setItem('tide_a4_side_borders', String(on));
            pushSettingsPatch({ notes: { a4_side_borders: on } });
            return { a4SideBorders: on };
        }),

    graphAnimation: getInitialGraphAnimation(),
    setGraphAnimation: (on: boolean) =>
        set(() => {
            if (typeof window !== 'undefined') localStorage.setItem('tide_graph_animation', String(on));
            pushSettingsPatch({ notes: { graph_animation: on } });
            return { graphAnimation: on };
        }),

    setSettingsModalOpen: (open: boolean, tab?: SettingsModalTab) =>
        set((state) => ({
            isSettingsModalOpen: open,
            settingsModalTab: tab || (open ? state.settingsModalTab : 'account'),
        })),

    setSettingsModalTab: (tab: SettingsModalTab) =>
        set({ settingsModalTab: tab }),

    setVariablesModalOpen: (open) =>
        set({ isVariablesModalOpen: open }),

    setSmartIsland: (state: SmartIslandState | null) =>
        set({ smartIslandState: state }),

    setEnabledExtensions: (extensions) => {
        set((state) => {
            const next =
                typeof extensions === 'function'
                    ? extensions(state.enabledExtensions)
                    : extensions;
            if (typeof window !== 'undefined') {
                try {
                    localStorage.setItem(
                        'tide_enabled_extensions',
                        JSON.stringify(next)
                    );
                } catch (e) {
                    console.warn('Failed to save extensions to localStorage', e);
                }
            }
            return { enabledExtensions: next };
        });
        pushSettingsPatch({ extensions: { enabled: get().enabledExtensions } });
    },

    setThemePreference: (pref: ThemePreference) =>
        set(() => {
            if (typeof window !== 'undefined') {
                try {
                    localStorage.setItem('tide_theme_preference', pref);
                } catch (e) {
                    console.warn('Failed to save theme preference to localStorage', e);
                }
            }
            let resolvedTheme: AppTheme = 'light';
            if (pref === 'system') {
                resolvedTheme =
                    typeof window !== 'undefined' &&
                    window.matchMedia('(prefers-color-scheme: dark)').matches
                        ? 'dark'
                        : 'light';
            } else {
                resolvedTheme = pref;
            }
            applyThemeClass(resolvedTheme);
            pushSettingsPatch({ appearance: { theme: pref } });
            return { themePreference: pref, theme: resolvedTheme };
        }),

    setAppPalette: (palette: AppPalette) =>
        set(() => {
            if (!isPalette(palette)) return {};
            try {
                localStorage.setItem(PALETTE_STORAGE_KEY, palette);
            } catch (e) {
                console.warn('Failed to save palette to localStorage', e);
            }
            applyPalette(palette);
            pushSettingsPatch({ appearance: { app_palette: palette } });
            return { appPalette: palette };
        }),

    setLanguage: (lang: AppLanguage) =>
        set(() => {
            if (typeof window !== 'undefined') {
                try {
                    localStorage.setItem('tide_language', lang);
                } catch (e) {
                    console.warn('Failed to save language to localStorage', e);
                }
            }
            pushSettingsPatch({ appearance: { language: lang } });
            return { language: lang };
        }),

    setNavigationMode: (mode: NavigationMode) =>
        set(() => {
            if (typeof window !== 'undefined') {
                try {
                    localStorage.setItem('tide_navigation_mode', mode);
                } catch (e) {
                    console.warn('Failed to save navigation mode to localStorage', e);
                }
            }
            pushSettingsPatch({ appearance: { navigation_mode: mode } });
            return { navigationMode: mode };
        }),

    setPaperPattern: (pattern: PaperPattern) =>
        set(() => {
            if (typeof window !== 'undefined') {
                try {
                    localStorage.setItem('tide_paper_pattern', pattern);
                } catch (e) {
                    console.warn('Failed to save paper pattern to localStorage', e);
                }
            }
            pushSettingsPatch({ notes: { paper_pattern: pattern } });
            return { paperPattern: pattern };
        }),

    setShowPageBreaks: (show: boolean) =>
        set(() => {
            if (typeof window !== 'undefined') {
                try {
                    localStorage.setItem('tide_show_page_breaks', String(show));
                } catch (e) {
                    console.warn('Failed to save show page breaks to localStorage', e);
                }
            }
            pushSettingsPatch({ notes: { show_page_breaks: show } });
            return { showPageBreaks: show };
        }),
});
