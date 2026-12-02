/**
 * Tab bar space: when the open tabs do not fit in the row, the least used note tabs are folded. Folded tabs leave the
 * rows and sit in a group of their own at the far right, each as an icon pill; hovering a pill unfolds just that one.
 * A tab the user dragged is pinned and never folds again. Plugin / view tabs (Todos, Kalender, Social, ...) never
 * fold. Pure functions, no DOM or store access.
 */

/** Width a normal tab is planned with (px). Real tabs size to their title between 120 and 220 px. */
export const TAB_READABLE_WIDTH = 120;
/** Width of a folded tab, an icon pill (px). */
export const TAB_STACK_WIDTH = 32;
/** Gap between two tabs (px). */
export const TAB_GAP = 4;
/** Room kept at the row ends (px). */
export const TAB_RESERVED = 24;

/** Width the row needs with `kept` normal tabs and `folded` stacked ones. */
export function rowNeed(kept: number, folded: number): number {
    if (kept + folded === 0) return 0;
    return kept * (TAB_READABLE_WIDTH + TAB_GAP) + folded * (TAB_STACK_WIDTH + TAB_GAP) + TAB_RESERVED;
}

export interface CollapseInput {
    /** Tab ids in display order */
    ids: string[];
    /** Tab ids that may fold (note tabs). Anything else always stays at full width. */
    foldable: ReadonlySet<string>;
    /** How often each tab was opened on this device (higher = more used) */
    usage: Readonly<Record<string, number>>;
    /** Id of the tab that is shown right now: never folded */
    activeId: string;
    /** Width available for the tab row (px) */
    available: number;
    /** Tabs the user placed by hand: they never fold */
    pinned?: ReadonlySet<string>;
}

/**
 * Returns the ids that should be folded, least used first, and only as many as needed to fit. Nothing folds while
 * the row fits at the planned width.
 */
export function tabsToFold({ ids, foldable, usage, activeId, available, pinned }: CollapseInput): string[] {
    const need = (folded: number) => rowNeed(ids.length - folded, folded);
    if (need(0) <= available) return [];

    // Least used first; among equals the one further left goes first.
    const candidates = ids
        .map((id, index) => ({ id, index }))
        .filter(({ id }) => foldable.has(id) && id !== activeId && !pinned?.has(id))
        .sort((a, b) => (usage[a.id] ?? 0) - (usage[b.id] ?? 0) || a.index - b.index)
        .map(({ id }) => id);

    const folded: string[] = [];
    for (const id of candidates) {
        folded.push(id);
        if (need(folded.length) <= available) break;
    }
    // If every candidate is folded and it still does not fit, the row simply scrolls.
    return folded;
}
