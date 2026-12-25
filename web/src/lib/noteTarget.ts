import { useDataStore } from '@/store/useDataStore';

/**
 * Parses the text after "@!" the same way the mention search does:
 * `Workspace:Ordner/Unterordner/Notiz`. Workspace and folders are optional.
 */
export function parseNoteTarget(raw: string): { safe: string | null; folders: string[]; title: string } {
    let rest = raw.trim();
    let safe: string | null = null;
    const colon = rest.indexOf(':');
    if (colon > 0) {
        const name = rest.slice(0, colon).trim();
        if (name) {
            safe = name.toLowerCase() === 'standard' || name.toLowerCase() === 'home' ? 'main' : name;
            rest = rest.slice(colon + 1).trim();
        }
    }
    const parts = rest.replace(/^\/+/, '').split('/').map((s) => s.trim());
    const title = parts[parts.length - 1] || 'Untitled';
    const folders = parts.slice(0, -1).filter(Boolean);
    return { safe, folders, title };
}

const normSafe = (s: unknown): string => {
    const v = typeof s === 'string' ? s.trim() : '';
    return !v || v.toLowerCase() === 'standard' || v.toLowerCase() === 'home' ? 'main' : v;
};

/** Sets the workspace of a note or folder, like the mention suggestion does for new notes. */
async function setSafe(id: string, safe: string): Promise<void> {
    const store = useDataStore.getState();
    try {
        if (typeof store.setNoteSafe === 'function') {
            await store.setNoteSafe(id, safe);
            return;
        }
        if (typeof store.updateFile === 'function') {
            const current = (store.notes || []).find((n) => n.id === id);
            const meta = (current?.metadata as Record<string, unknown> | undefined) || {};
            await store.updateFile(id, { safe, metadata: { ...meta, safe } });
        }
    } catch (err) {
        console.warn('setSafe for target note failed:', err);
    }
}

/**
 * Creates the note for a "@!" placeholder at its target: the folders are found or created,
 * the note goes into them and into the given workspace. Returns the new note id and its title.
 */
export async function createNoteAtTarget(raw: string): Promise<{ id: string; title: string; safe: string | null }> {
    const { safe, folders, title } = parseNoteTarget(raw);
    let parentId: string | null = null;

    for (const segment of folders) {
        const notes = useDataStore.getState().notes || [];
        const existing = notes.find(
            (f) =>
                !!f &&
                f.type === 'folder' &&
                !f.isGroup &&
                (f.parent_id || null) === parentId &&
                (f.title || '').trim().toLowerCase() === segment.toLowerCase() &&
                (!safe || normSafe(f.safe || (f.metadata as Record<string, unknown> | undefined)?.safe) === normSafe(safe)),
        );
        if (existing) {
            parentId = existing.id;
            continue;
        }
        const createFolder = useDataStore.getState().createFolder;
        const folderId = await createFolder(segment, parentId);
        if (safe) await setSafe(folderId, safe);
        parentId = folderId;
    }

    const id = await useDataStore.getState().createNote(title, undefined, parentId);
    if (safe) await setSafe(id, safe);
    return { id, title, safe };
}
