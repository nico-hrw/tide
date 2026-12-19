export const DT = {
    // Typography
    fontSans: "'Inter', system-ui, -apple-system, sans-serif",

    // Radii
    radiusSm: '6px',
    radius: '8px',
    radiusUi: '8px',
    cardRadius: '14px',
    radiusLg: '14px',
    radiusModal: '24px',

    blur: '12px',
    glass: (isDark = false) => isDark ? 'rgba(0, 0, 0, 0.6)' : 'rgba(255, 255, 255, 0.8)',
    chip: (active = false, isDark = false) => active 
        ? 'bg-blue-600 text-white' 
        : isDark ? 'bg-white/10 text-gray-300' : 'bg-gray-100 text-gray-700',
    accent: '#3b82f6',
    cardBg: (isDark = false) => isDark ? '#18181b' : '#ffffff',
    mutedText: (isDark = false) => isDark ? '#9ca3af' : '#6b7280',
    primaryText: (isDark = false) => isDark ? '#ffffff' : '#111827',

    // Home page hero card (current appointment): muted slate blue, deliberately not glowing
    heroGradient: 'linear-gradient(135deg, #3f5b85 0%, #334c74 55%, #2b3f61 100%)',
    heroShadow: '0 6px 18px rgba(43, 63, 97, 0.18)',
    heroInk: '#ffffff',

    // Morning Briefing editorial tokens (light/dark via globals.css)
    briefing: {
        accent: 'var(--t2-briefing-accent)',
        tagBg: 'var(--t2-briefing-tag-bg)',
        tagInk: 'var(--t2-briefing-tag-ink)',
        todoBg: 'var(--t2-briefing-todo-bg)',
        todoInk: 'var(--t2-briefing-todo-ink)',
        overdueInk: 'var(--t2-briefing-overdue)',
        tagRadius: '4px',
        cardRadius: '14px',
        pills: {
            event: { bg: 'var(--t2-briefing-pill-event-bg)', ink: 'var(--t2-briefing-pill-event-ink)' },
            todo:  { bg: 'var(--t2-briefing-pill-todo-bg)',  ink: 'var(--t2-briefing-pill-todo-ink)' },
            note:  { bg: 'var(--t2-briefing-pill-note-bg)',  ink: 'var(--t2-briefing-pill-note-ink)' },
            warn:  { bg: 'var(--t2-briefing-pill-warn-bg)',  ink: 'var(--t2-briefing-pill-warn-ink)' },
            text:  { bg: 'var(--t2-sub)',                    ink: 'var(--t2-ink)' },
        },
    },

    // Elevation & Shadows
    shadowSm: '0 1px 2px 0 rgb(0 0 0 / 0.05)',
    shadowFloat: '0px 8px 24px rgba(0, 0, 0, 0.08)',
    shadowE1: '0px 4px 16px 0px rgba(17, 24, 39, 0.06)',
    shadowE2: '0px 24px 64px 0px rgba(17, 24, 39, 0.16)',
    shadowModal: '0px 24px 64px rgba(0, 0, 0, 0.16)',

    // Surfaces & Boxes
    surface: {
        card: 'var(--surface-card, var(--sidebar-bg))',
        cardBorder: 'var(--surface-card-border, var(--border-color))',
        modal: 'var(--surface-modal, var(--background))',
        modalBorder: 'var(--surface-modal-border, var(--border-color))',
    },

    // Highlights / Markierungen
    highlights: {
        yellow: { bg: 'var(--highlight-yellow)', text: 'var(--highlight-yellow-text)', hex: '#fef08a' },
        green: { bg: 'var(--highlight-green)', text: 'var(--highlight-green-text)', hex: '#bbf7d0' },
        blue: { bg: 'var(--highlight-blue)', text: 'var(--highlight-blue-text)', hex: '#bfdbfe' },
        purple: { bg: 'var(--highlight-purple)', text: 'var(--highlight-purple-text)', hex: '#e9d5ff' },
        pink: { bg: 'var(--highlight-pink)', text: 'var(--highlight-pink-text)', hex: '#fbcfe8' },
    },

    // Semantic Status Pairs (Kapitel 02)
    status: {
        success: { fg: '#2E7D32', bg: '#E8F5E9' },
        warning: { fg: '#8A4B00', bg: '#FFF3E0' },
        danger: { fg: '#FFFFFF', bg: '#B42318' },
        info: { fg: '#111827', bg: '#F3F4F6' },
    },

    // Modal tokens (Figma Design System)
    modal: {
        radius: '24px',
        controlRadius: '8px',
        closeRadius: '12px',
        shadow: '0px 24px 64px 0px rgba(17, 24, 39, 0.16)',
        scrim: 'rgba(17, 24, 39, 0.20)',
        maxWidth: '520px',
        bg: (isDark = false) => isDark ? '#18181b' : '#ffffff',
        border: (isDark = false) => isDark ? '#27272a' : '#e5e7eb',
    },

    // Overlay system (Dialog, Popover, buttons). Danger colors live in globals.css (light + dark).
    overlay: {
        backdrop: 'color-mix(in srgb, var(--t2-ink) 20%, transparent)',
        radius: 'var(--radius-modal, 24px)',
        shadow: 'var(--shadow-modal)',
        surface: 'var(--t2-surface)',
        border: 'var(--t2-line)',
        padding: { head: '24px 24px 8px', body: '8px 24px', foot: '16px 24px 24px' },
        titleSize: '22px',
        descriptionSize: '14px',
        bodySize: '14px',
        danger: {
            bg: 'var(--overlay-danger-bg)',
            hover: 'var(--overlay-danger-hover)',
            text: 'var(--overlay-danger-text)',
        },
    },

    // Colors & Typography tokens (Figma Design System)
    foreground: '#111827',
    textBody: '#2c2c2c',
    textMuted: '#596170',
    borderColor: '#e5e7eb',
    borderControl: '#7c8493',
    sidebarBg: '#f9fafb',
    hoverBg: '#f5f5f5',
    danger: '#b42318',

    // Event popup: icon colour of an option while hovered or switched on
    eventAction: {
        favorite: '#CA8A04',
        todo: '#2563EB',
        cancel: '#EA580C',
        share: '#0D9488',
    },

    // Motion & Microanimation presets
    motion: {
        fast: 0.12,
        normal: 0.2,
        slow: 0.3,
        easeOut: [0.2, 0.8, 0.2, 1] as const,
        spring: { type: 'spring' as const, stiffness: 420, damping: 32 },
        springSnappy: { type: 'spring' as const, stiffness: 520, damping: 34 },
    },
};

/**
 * Tide 2 – Terminfarben (Palette Nr. 1). Werte müssen mit den CSS-Variablen
 * `--cal-*` in globals.css übereinstimmen.
 */
export const calendarPalette = {
    praktikum: { bg: 'var(--cal-praktikum)', ink: 'var(--cal-praktikum-ink)' },
    studium: { bg: 'var(--cal-studium)', ink: 'var(--cal-studium-ink)' },
    social: { bg: 'var(--cal-social)', ink: 'var(--cal-social-ink)' },
    uni: { bg: 'var(--cal-uni)', ink: 'var(--cal-uni-ink)' },
    geb: { bg: 'var(--cal-geb)', ink: 'var(--cal-geb-ink)' },
} as const;

/**
 * Preview chips for the palette picker in the settings: [background, surface, ink, accent] per mode.
 * Must mirror the --t2-* values in app/globals.css (tide) and app/palettes.css (the others).
 */
export const PALETTE_PREVIEW: Record<'tide' | 'warm' | 'slate' | 'christmas', { light: string[]; dark: string[] }> = {
    tide:      { light: ['#FFFFFF', '#F6F6F7', '#0E0E10', '#2F3138'], dark: ['#0B0B0D', '#131316', '#F4F4F5', '#E4E4E7'] },
    warm:      { light: ['#FAF9F5', '#F3F1EA', '#1F1E1D', '#C15F3C'], dark: ['#1C1B19', '#262522', '#F2EFE8', '#E08A66'] },
    slate:     { light: ['#FFFFFF', '#F4F6F8', '#0F172A', '#3B5B8C'], dark: ['#0C1018', '#121821', '#EAF0F8', '#8FB0E6'] },
    christmas: { light: ['#F9FBF9', '#EFF4F0', '#132219', '#B92B32'], dark: ['#0D1512', '#14201B', '#F1F5F2', '#D94B4B'] },
};

export const glass = DT.glass;
export const chip = DT.chip;
export const tokens = DT;

export const SAFE_PALETTE: Record<string, { light: string; dark: string; border: string; bg: string }> = {
    main:     { light: '#4A6B82', dark: '#7EA2BD', border: '#cbd5e1', bg: 'rgba(74, 107, 130, 0.08)' }, // Muted Steel Blue
    Standard: { light: '#4A6B82', dark: '#7EA2BD', border: '#cbd5e1', bg: 'rgba(74, 107, 130, 0.08)' }, // Muted Steel Blue
    Archiv:   { light: '#8C6D46', dark: '#C4A47C', border: '#e2d9cc', bg: 'rgba(140, 109, 70, 0.08)' }, // Warm Muted Sand / Amber
    Personal: { light: '#5E7A68', dark: '#8DAFA0', border: '#cce3d8', bg: 'rgba(94, 122, 104, 0.08)' }, // Sage
    Work:     { light: '#70607A', dark: '#A493AE', border: '#ddd6e5', bg: 'rgba(112, 96, 122, 0.08)' }, // Muted Dusty Violet
};

export function getSafeColor(safeName?: string, isDark: boolean = false): string {
    if (!safeName) return isDark ? '#94a3b8' : '#64748b';
    const match = SAFE_PALETTE[safeName];
    if (match) return isDark ? match.dark : match.light;
    // Deterministic fallback from muted palette
    const fallbackColors = [
        { light: '#5A6B7C', dark: '#8FA3B8' },
        { light: '#7C675A', dark: '#B89F8F' },
        { light: '#5A7C6B', dark: '#8FB8A1' },
        { light: '#6E5A7C', dark: '#A78FB8' },
        { light: '#7C5A6E', dark: '#B88FA7' },
    ];
    let hash = 0;
    for (let i = 0; i < safeName.length; i++) hash = safeName.charCodeAt(i) + ((hash << 5) - hash);
    const idx = Math.abs(hash) % fallbackColors.length;
    return isDark ? fallbackColors[idx].dark : fallbackColors[idx].light;
}

export default DT;
