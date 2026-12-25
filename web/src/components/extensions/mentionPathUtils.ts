export interface PathDataItem {
    id: string;
    title?: string;
    type?: string;
    parent_id?: string | null;
    isGroup?: boolean;
    safe?: string;
    metadata?: Record<string, unknown>;
}

export interface PathSuggestionItem {
    id: string;
    label: string;
    title?: string;
    type: 'note' | 'folder' | 'action';
    query?: string;
    isGhost: boolean;
    pathSegments?: string[];
    baseParentId?: string | null;
    cleanNoteTitle?: string;
    safe?: string;
    pathCompletion?: string;
}

export interface ResolvePathSuggestionsParams {
    query: string;
    notes: PathDataItem[];
    folders: PathDataItem[];
    activeNoteId?: string | null;
    allNotes?: PathDataItem[];
    targetSafe?: string;
}

/** Normalize workspace/safe names (`'standard'` / `'home'` -> `'main'`). */
export function normalizeSafeName(safeName?: string | null): string {
    const trimmed = (safeName || 'main').trim();
    if (!trimmed || trimmed.toLowerCase() === 'standard' || trimmed.toLowerCase() === 'home') {
        return 'main';
    }
    return trimmed;
}

/** Extract the normalized workspace/safe name for a note or folder item. */
export function getItemSafe(item: PathDataItem): string {
    const metaSafe = typeof item.metadata?.safe === 'string' ? item.metadata.safe : undefined;
    return normalizeSafeName(item.safe || metaSafe || 'main');
}

/** Check whether a note or folder belongs to the given target workspace/safe. */
export function itemMatchesSafe(item: PathDataItem, targetSafe: string): boolean {
    return getItemSafe(item).toLowerCase() === normalizeSafeName(targetSafe).toLowerCase();
}

/**
 * Resolve folder/note suggestions and a `NEW_PATH_NOTE` action for path queries
 * (`/Ordner/Notiz`, `./Notiz`, `/./Notiz`, `../Notiz`, `/../Notiz`, or scoped to a workspace).
 */
export function resolvePathSuggestions(params: ResolvePathSuggestionsParams): PathSuggestionItem[] {
    const rawQuery = params.query.trim();
    const cleanPath = rawQuery.replace(/^\/+/, '');
    const parts = cleanPath.split('/');
    const cleanNoteTitle = (parts[parts.length - 1] ?? '').trim();
    const rawFolderParts = parts.slice(0, -1).map((s) => s.trim()).filter(Boolean);

    const folderMap = new Map<string, PathDataItem>(
        params.folders.map((f) => [f.id, f]),
    );

    const getFolderPathSegments = (parentId?: string | null): string[] => {
        const segs: string[] = [];
        let cur: string | null | undefined = parentId;
        const seen = new Set<string>();
        while (cur && folderMap.has(cur) && !seen.has(cur)) {
            seen.add(cur);
            const folder = folderMap.get(cur);
            if (folder?.title) {
                segs.unshift(folder.title);
            }
            cur = folder?.parent_id ?? null;
        }
        return segs;
    };

    const activeNote = params.activeNoteId
        ? (params.allNotes ?? params.notes).find((n) => n.id === params.activeNoteId)
        : undefined;
    let activeFolderId: string | null = activeNote?.parent_id ?? null;
    if (activeFolderId && !folderMap.has(activeFolderId)) {
        activeFolderId = null;
    }

    const startsRelative = rawFolderParts[0] === '.' || rawFolderParts[0] === '..';
    let baseFolderId: string | null = startsRelative ? activeFolderId : null;
    const remainingFolderSegments: string[] = [];

    for (const seg of rawFolderParts) {
        if (seg === '.') {
            continue;
        }
        if (seg === '..') {
            if (remainingFolderSegments.length > 0) {
                remainingFolderSegments.pop();
            } else {
                baseFolderId = baseFolderId ? (folderMap.get(baseFolderId)?.parent_id ?? null) : null;
            }
            continue;
        }
        remainingFolderSegments.push(seg);
    }

    const baseSegments = getFolderPathSegments(baseFolderId);
    const effectiveFolderSegments = [...baseSegments, ...remainingFolderSegments];
    const targetSafe = params.targetSafe ? normalizeSafeName(params.targetSafe) : undefined;

    const matchesEffectivePrefix = (segs: string[]): boolean =>
        effectiveFolderSegments.length === 0 ||
        (segs.length >= effectiveFolderSegments.length &&
            effectiveFolderSegments.every((seg, idx) =>
                segs[idx]?.toLowerCase().includes(seg.toLowerCase()),
            ));

    const lowerNoteTitle = cleanNoteTitle.toLowerCase();

    const matchedFolders: PathSuggestionItem[] = params.folders
        .map((f) => ({ folder: f, segs: getFolderPathSegments(f.id) }))
        .filter(({ segs }) => {
            if (segs.length <= effectiveFolderSegments.length) return false;
            if (!matchesEffectivePrefix(segs)) return false;
            if (!lowerNoteTitle) return true;
            const folderName = segs[segs.length - 1] ?? '';
            return folderName.toLowerCase().includes(lowerNoteTitle);
        })
        .sort((a, b) => a.segs.length - b.segs.length)
        .slice(0, 4)
        .map(({ folder, segs }) => {
            const pathStr = segs.join('/');
            const displayPath = `/${pathStr}/`;
            return {
                id: folder.id,
                label: displayPath,
                title: folder.title || pathStr,
                type: 'folder',
                isGhost: false,
                ...(targetSafe ? { safe: targetSafe } : {}),
                pathCompletion: targetSafe ? `${targetSafe}:${pathStr}/` : displayPath,
            };
        });

    const normalizedSearchPath = [...effectiveFolderSegments, cleanNoteTitle]
        .filter(Boolean)
        .join('/')
        .toLowerCase();

    const matchedPathNotes: PathSuggestionItem[] = params.notes
        .filter((f) => {
            const noteFolderSegs = getFolderPathSegments(f.parent_id);
            const noteTitle = f.title || '';
            const notePathString = `/${[...noteFolderSegs, noteTitle].join('/')}`;
            const matchBySegments = matchesEffectivePrefix(noteFolderSegs);
            const matchByTitle = !lowerNoteTitle || noteTitle.toLowerCase().includes(lowerNoteTitle);
            const matchByPath =
                normalizedSearchPath.length > 0 &&
                notePathString.toLowerCase().includes(normalizedSearchPath);
            return (matchBySegments && matchByTitle) || matchByPath;
        })
        .slice(0, 5)
        .map((f) => {
            const noteFolderSegs = getFolderPathSegments(f.parent_id);
            const title = f.title || f.id;
            const pathStr = [...noteFolderSegs, title].join('/');
            const displayPath = `/${pathStr}`;
            return {
                id: f.id,
                label: displayPath,
                title,
                type: 'note',
                isGhost: false,
                ...(targetSafe ? { safe: targetSafe } : {}),
                pathCompletion: targetSafe ? `${targetSafe}:${pathStr}` : displayPath,
            };
        });

    const displayCreateTitle = cleanNoteTitle || 'Untitled';
    const normalizedCreatePath = `/${[...effectiveFolderSegments, displayCreateTitle].join('/')}`;
    const createLabel = targetSafe
        ? `[+] In "${targetSafe}" erstellen: ${normalizedCreatePath}`
        : `[+] Erstellen: ${normalizedCreatePath}`;

    const createItem: PathSuggestionItem = {
        id: 'NEW_PATH_NOTE',
        label: createLabel,
        title: displayCreateTitle,
        query: params.query,
        type: 'action',
        isGhost: false,
        baseParentId: baseFolderId,
        pathSegments: remainingFolderSegments,
        cleanNoteTitle: displayCreateTitle,
        ...(targetSafe ? { safe: targetSafe } : {}),
    };

    return [...matchedFolders, ...matchedPathNotes, createItem];
}

/** Build matching top-level folder items for a workspace query without `/` (e.g. `@dev:Ord`). */
export function buildSafeTopFolderItems(
    folders: PathDataItem[],
    targetSafe: string,
    subQuery: string,
): PathSuggestionItem[] {
    const safeNorm = normalizeSafeName(targetSafe);
    const folderIds = new Set(folders.map((f) => f.id));
    const topLevelFolders = folders.filter((f) => !f.parent_id || !folderIds.has(f.parent_id));
    const lowSub = subQuery.trim().toLowerCase();

    return (lowSub
        ? topLevelFolders.filter((f) => (f.title || '').toLowerCase().includes(lowSub))
        : topLevelFolders
    )
        .slice(0, 4)
        .map((f) => {
            const folderTitle = f.title || f.id;
            return {
                id: f.id,
                label: `/${folderTitle}/`,
                title: folderTitle,
                safe: safeNorm,
                type: 'folder',
                isGhost: false,
                pathCompletion: `${safeNorm}:${folderTitle}/`,
            };
        });
}

/** Compute the `@query` replacement string for Tab-completion (or folder click). */
export function computeTabCompletedQuery(item: {
    pathCompletion?: string;
    safe?: string;
    label?: string;
    title?: string;
}): string {
    if (item.pathCompletion) {
        return item.pathCompletion;
    }
    if (item.safe && item.label) {
        if (item.label.startsWith('[Workspace:')) {
            return `${item.safe}:${item.title || ''}`;
        }
        if (item.label.startsWith('/')) {
            return `${item.safe}:${item.label}`;
        }
        return `${item.safe}:${item.title || item.label}`;
    }
    if (item.label?.startsWith('/')) {
        return item.label;
    }
    return item.title || item.label || '';
}
