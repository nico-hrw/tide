/**
 * How tags the user hides by default are treated: "default" hides them, "include" shows them too,
 * "only" shows just the hidden ones.
 */
export type HiddenTagMode = 'default' | 'include' | 'only';

export interface TagFilter {
    tagIds: string[];
    untagged: boolean;
    /** Missing means "default". */
    hidden?: HiddenTagMode;
    /** Tags hidden in this view only (calendar eye toggle). An item whose known tags are all excluded is hidden. */
    excluded?: string[];
}

export const EMPTY_TAG_FILTER: TagFilter = { tagIds: [], untagged: false };

export function isTagFilterActive(filter: TagFilter): boolean {
    return filter.tagIds.length > 0 || filter.untagged || (filter.hidden ?? 'default') !== 'default' || (filter.excluded?.length ?? 0) > 0;
}

/** True when the item has known tags and every one of them is excluded in this view. */
export function isExcludedByTagFilter(tagIdsOfItem: string[], filter: TagFilter, knownTagIds: ReadonlySet<string>): boolean {
    const excluded = filter.excluded ?? [];
    if (excluded.length === 0) return false;
    const known = tagIdsOfItem.filter((id) => knownTagIds.has(id));
    return known.length > 0 && known.every((id) => excluded.includes(id));
}

/**
 * An item is hidden by default when it has known tags and every one of them is hidden in settings.
 * An item with at least one visible tag, or without tags, stays visible.
 */
export function isHiddenByDefault(tagIdsOfItem: string[], knownTagIds: Set<string>, hiddenTagIds: ReadonlySet<string>): boolean {
    const known = tagIdsOfItem.filter((id) => knownTagIds.has(id));
    return known.length > 0 && known.every((id) => hiddenTagIds.has(id));
}

const NO_HIDDEN: ReadonlySet<string> = new Set();

export function matchesTagFilter(
    tagIdsOfItem: string[],
    filter: TagFilter,
    knownTagIds: Set<string>,
    hiddenTagIds: ReadonlySet<string> = NO_HIDDEN,
): boolean {
    if (isExcludedByTagFilter(tagIdsOfItem, filter, knownTagIds)) return false;
    const mode = filter.hidden ?? 'default';
    const hidden = isHiddenByDefault(tagIdsOfItem, knownTagIds, hiddenTagIds);
    if (mode === 'default' && hidden) return false;
    if (mode === 'only' && !hidden) return false;
    if (!isTagFilterActive(filter)) return true;
    if (filter.tagIds.length === 0 && !filter.untagged) return true;
    const known = tagIdsOfItem.filter((id) => knownTagIds.has(id));
    if (filter.untagged && known.length === 0) return true;
    return filter.tagIds.some((id) => known.includes(id));
}

export function toggleTagInFilter(filter: TagFilter, tagId: string): TagFilter {
    const tagIds = filter.tagIds.includes(tagId)
        ? filter.tagIds.filter((id) => id !== tagId)
        : [...filter.tagIds, tagId];
    return { ...filter, tagIds };
}

export function toggleExcludedTag(filter: TagFilter, tagId: string): TagFilter {
    const current = filter.excluded ?? [];
    const excluded = current.includes(tagId) ? current.filter((id) => id !== tagId) : [...current, tagId];
    return { ...filter, excluded };
}

export function toggleUntaggedInFilter(filter: TagFilter): TagFilter {
    return { ...filter, untagged: !filter.untagged };
}

/** Drops tag ids that are not in the registry (e.g. deleted tags). */
export function pruneTagFilter(filter: TagFilter, knownTagIds: Set<string>): TagFilter {
    const tagIds = filter.tagIds.filter((id) => knownTagIds.has(id));
    const excluded = filter.excluded?.filter((id) => knownTagIds.has(id));
    const unchanged = tagIds.length === filter.tagIds.length && (excluded?.length ?? 0) === (filter.excluded?.length ?? 0);
    if (unchanged) return filter;
    return { ...filter, tagIds, ...(excluded ? { excluded } : {}) };
}

/** Texts for an active todo tag filter; a filter that only selects "untagged" must not read like a tag named "Ohne Tag". */
export function tagFilterTexts(label: string, tagIds: string[]): {
    sectionTitle: string; emptyTitle: string; emptyHint: string; createLabel: string;
} {
    if (tagIds.length === 0) {
        return {
            sectionTitle: label,
            emptyTitle: 'Keine Aufgaben ohne Tag',
            emptyHint: 'Es gibt aktuell keine passenden Aufgaben ohne Tag.',
            createLabel: 'Aufgabe ohne Tag erstellen',
        };
    }
    return {
        sectionTitle: `#${label}`,
        emptyTitle: `Keine Aufgaben mit #${label}`,
        emptyHint: `Es gibt aktuell keine passenden Aufgaben mit dem Tag #${label}.`,
        createLabel: `Aufgabe mit #${label} erstellen`,
    };
}
