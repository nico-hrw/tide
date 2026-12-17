import { apiFetch } from '@/lib/api';
import { createTargetSafe } from '@/lib/todoSafes';
import { pushSettingsPatch } from '../../lib/settingsSync';
import { loadCachedNotes, saveNotesToOfflineCache } from './fsHelpers';
import type { DataItem, DataStoreSlice, NoteLayout, NoteMargin, NotesSlice } from './types';

export { loadCachedNotes, saveNotesToOfflineCache };

function loadCachedOrderedNoteIds(): string[] {
    if (typeof window === 'undefined') return [];
    try {
        const raw = localStorage.getItem('tide_ordered_note_ids');
        return raw ? JSON.parse(raw) : [];
    } catch {
        return [];
    }
}

function getInitialNoteLayout(): NoteLayout {
    if (typeof window === 'undefined') return 'a4';
    const saved = localStorage.getItem('tide_note_layout');
    if (saved === 'thin' || saved === 'normal' || saved === 'wide' || saved === 'extra-wide' || saved === 'a4') {
        return saved;
    }
    return 'a4';
}

function getInitialNoteMargin(): NoteMargin {
    if (typeof window === 'undefined') return 'normal';
    const saved = localStorage.getItem('tide_note_margin');
    if (saved === 'compact' || saved === 'normal' || saved === 'wide') {
        return saved;
    }
    return 'normal';
}

function normalizeJournalWorkspaces(workspaces: unknown[]): string[] {
    return Array.from(
        new Set(
            workspaces
                .filter((w): w is string => typeof w === 'string')
                .map((w) => w.trim())
                .filter(Boolean)
                .map((w) => (w === 'Standard' ? 'main' : w))
        )
    );
}

function getInitialJournalWorkspaces(): string[] {
    if (typeof window === 'undefined') return ['main'];
    try {
        const raw = localStorage.getItem('tide_journal_workspaces');
        if (!raw) return ['main'];
        const parsed: unknown = JSON.parse(raw);
        return Array.isArray(parsed) ? normalizeJournalWorkspaces(parsed) : ['main'];
    } catch {
        return ['main'];
    }
}

export const createNotesSlice: DataStoreSlice<NotesSlice> = (set, get) => ({
    notes: loadCachedNotes(),
    orderedNoteIds: loadCachedOrderedNoteIds(),
    activeNoteId: null,
    activeParentId: null,
    noteLayout: getInitialNoteLayout(),
    noteMargin: getInitialNoteMargin(),
    noteCaretPositions: {},
    journalWorkspaces: getInitialJournalWorkspaces(),

    setNotes: (notes: DataItem[]) => {
        saveNotesToOfflineCache(notes);
        set({ notes });
    },

    setOrderedNoteIds: (orderedNoteIds: string[]) => {
        if (typeof window !== 'undefined') {
            try {
                localStorage.setItem('tide_ordered_note_ids', JSON.stringify(orderedNoteIds));
            } catch {
                // Ignore storage errors (e.g. quota exceeded)
            }
        }
        set({ orderedNoteIds });
    },

    setActiveNoteId: (activeNoteId: string | null) => set({ activeNoteId }),

    setActiveParentId: (activeParentId: string | null) => set({ activeParentId }),

    setNoteLayout: (layout: NoteLayout | ((prev: NoteLayout) => NoteLayout)) =>
        set((s) => {
            const next = typeof layout === 'function' ? layout(s.noteLayout) : layout;
            if (typeof window !== 'undefined') {
                localStorage.setItem('tide_note_layout', next);
            }
            pushSettingsPatch({ notes: { note_layout: next } });
            return { noteLayout: next };
        }),

    setNoteMargin: (margin: NoteMargin) => {
        if (typeof window !== 'undefined') {
            localStorage.setItem('tide_note_margin', margin);
        }
        pushSettingsPatch({ notes: { note_margin: margin } });
        set({ noteMargin: margin });
    },

    setJournalWorkspaces: (workspaces: string[]) => {
        const next = normalizeJournalWorkspaces(workspaces);
        if (typeof window !== 'undefined') {
            try {
                localStorage.setItem('tide_journal_workspaces', JSON.stringify(next));
            } catch {
                // Ignore storage errors (e.g. quota exceeded)
            }
        }
        pushSettingsPatch({ notes: { journal_workspaces: next } });
        set({ journalWorkspaces: next });
    },

    setNoteCaretPosition: (noteId: string, pos: { from: number; to: number }) =>
        set((s) => ({
            noteCaretPositions: { ...s.noteCaretPositions, [noteId]: pos },
        })),

    createNote: async (
        title: string,
        initialContent?: unknown,
        parentIdOverride?: string | null,
        extraMeta?: Record<string, unknown>
    ): Promise<string> => {
        const state = get();
        const targetParentId =
            parentIdOverride !== undefined
                ? parentIdOverride
                : state.activeParentId || null;
        // The workspace the user is in (default one if active); unchanged when none is active.
        const defaultSafe = createTargetSafe(state.defaultSafe, state.activeSafes);
        const resolvedSafe = typeof extraMeta?.safe === 'string' ? extraMeta.safe : defaultSafe;
        if (!state.privateKey || !state.publicKey) {
            const fallbackId = crypto.randomUUID();
            set((s) => {
                const nextNotes: DataItem[] = [
                    ...s.notes,
                    {
                        id: fallbackId,
                        title,
                        type: 'note',
                        parent_id: targetParentId,
                        safe: resolvedSafe,
                        ...(extraMeta ? { metadata: { title, safe: resolvedSafe, ...extraMeta } } : {}),
                    },
                ];
                saveNotesToOfflineCache(nextNotes);
                return { notes: nextNotes };
            });
            return fallbackId;
        }

        try {
            // [V2-PIPELINE] Use envelope encryption so the note is immediately shareable.
            // V1 stored fileKey inside secured_meta, making access_keys empty and sharing impossible.
            const cryptoV2 = await import('@/lib/cryptoV2');
            const cryptoLib = await import('@/lib/crypto');

            // Use initialContent if provided (must be valid Tiptap JSON),
            // otherwise default to a block-based empty doc.
            const docContent =
                initialContent && typeof initialContent === 'object'
                    ? initialContent
                    : {
                          type: 'doc',
                          content: [
                              {
                                  type: 'paragraph',
                                  attrs: { blockId: crypto.randomUUID() },
                              },
                          ],
                      };

            // 1. Encrypt content with a fresh DEK; wrap DEK with owner's RSA public key
            const v2Result = await cryptoV2.encryptFileV2(
                JSON.stringify(docContent),
                state.publicKey
            );
            const accessKeysMap = { [state.myId!]: v2Result.encrypted_dek };

            // 2. Secure metadata: title only (fileKey is now managed via access_keys)
            const securedMeta = await cryptoLib.encryptMetadata(
                { title },
                state.publicKey
            );

            const mergedMetadata = { ...v2Result.metadata, title, safe: defaultSafe, ...extraMeta };

            const res = await apiFetch('/api/v1/files', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    type: 'note',
                    parent_id:
                        parentIdOverride !== undefined
                            ? parentIdOverride
                            : state.activeParentId || null,
                    size: new Blob([v2Result.content_ciphertext]).size,
                    public_meta: {},
                    secured_meta: securedMeta,
                    visibility: 'private',
                    version: 2,
                    metadata: mergedMetadata,
                    access_keys: accessKeysMap,
                }),
            });

            if (!res.ok) throw new Error('Backend failed to create note');
            const newFile = (await res.json()) as { id: string; [key: string]: unknown };

            // 3. Upload the V2-formatted ciphertext blob
            await apiFetch(`/api/v1/files/${newFile.id}/upload`, {
                method: 'POST',
                body: v2Result.content_ciphertext,
            });

            const targetParentId =
                parentIdOverride !== undefined
                    ? parentIdOverride
                    : state.activeParentId || null;
            const newNote: DataItem = {
                ...newFile,
                title,
                type: 'note',
                parent_id: targetParentId,
                safe: resolvedSafe,
                isLocked: false,
                metadata: mergedMetadata,
                access_keys: accessKeysMap,
            };

            try {
                const { syncNoteAIKey } = await import('@/lib/aiWorkspaceCrypto');
                const updatedAccessKeys = await syncNoteAIKey(
                    newNote as unknown as Parameters<typeof syncNoteAIKey>[0],
                    [...state.notes, newNote] as unknown as Parameters<typeof syncNoteAIKey>[1],
                    state.myId!,
                    state.privateKey,
                );
                if (updatedAccessKeys) {
                    newNote.access_keys = updatedAccessKeys;
                }
            } catch (aiErr) {
                console.warn('[createNote] Failed to attach workspace AI key', aiErr);
            }

            set((s) => {
                const nextNotes = [...s.notes, newNote];
                saveNotesToOfflineCache(nextNotes);
                return {
                    notes: nextNotes,
                    metadataCache: {
                        ...s.metadataCache,
                        [newFile.id]: {
                            title,
                            isLocked: false,
                            parent_id: targetParentId,
                            safe: resolvedSafe,
                            ...extraMeta,
                        },
                    },
                };
            });
            return newFile.id;
        } catch (e) {
            console.error('Failed to create note on server', e);
            const fallbackId = crypto.randomUUID();
            set((s) => {
                const nextNotes: DataItem[] = [
                    ...s.notes,
                    {
                        id: fallbackId,
                        title,
                        type: 'note',
                        ...(extraMeta ? { metadata: { title, ...extraMeta } } : {}),
                    },
                ];
                saveNotesToOfflineCache(nextNotes);
                return { notes: nextNotes };
            });
            return fallbackId;
        }
    },

    createCanvasNote: async (title: string): Promise<string> => {
        const state = get();
        if (!state.privateKey || !state.publicKey) {
            const fallbackId = crypto.randomUUID();
            set((s) => {
                const nextNotes: DataItem[] = [...s.notes, { id: fallbackId, title, type: 'canvas' }];
                saveNotesToOfflineCache(nextNotes);
                return { notes: nextNotes };
            });
            return fallbackId;
        }

        try {
            const cryptoV2 = await import('@/lib/cryptoV2');
            const cryptoLib = await import('@/lib/crypto');

            const emptyCanvas = JSON.stringify({
                version: 1,
                noteId: 'placeholder',
                canvasWidth: 4000,
                canvasHeight: 3000,
                items: [],
            });

            const v2Result = await cryptoV2.encryptFileV2(
                emptyCanvas,
                state.publicKey
            );
            const accessKeysMap = { [state.myId!]: v2Result.encrypted_dek };
            const securedMeta = await cryptoLib.encryptMetadata(
                { title },
                state.publicKey
            );

            const res = await apiFetch('/api/v1/files', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    type: 'canvas',
                    parent_id: state.activeParentId || null,
                    size: new Blob([v2Result.content_ciphertext]).size,
                    public_meta: {},
                    secured_meta: securedMeta,
                    visibility: 'private',
                    version: 2,
                    metadata: { ...v2Result.metadata, title },
                    access_keys: accessKeysMap,
                }),
            });

            if (!res.ok) throw new Error('Backend failed to create canvas note');
            const newFile = (await res.json()) as { id: string; [key: string]: unknown };

            await apiFetch(`/api/v1/files/${newFile.id}/upload`, {
                method: 'POST',
                body: v2Result.content_ciphertext,
            });

            const newNote: DataItem = {
                id: newFile.id,
                title,
                type: 'canvas',
                parent_id: state.activeParentId || null,
            };

            set((s) => {
                const nextNotes = [...s.notes, newNote];
                saveNotesToOfflineCache(nextNotes);
                return {
                    notes: nextNotes,
                    metadataCache: {
                        ...s.metadataCache,
                        [newFile.id]: { title },
                    },
                };
            });
            return newFile.id;
        } catch (e) {
            console.error('Failed to create canvas note on server', e);
            const fallbackId = crypto.randomUUID();
            set((s) => {
                const nextNotes: DataItem[] = [...s.notes, { id: fallbackId, title, type: 'canvas' }];
                saveNotesToOfflineCache(nextNotes);
                return { notes: nextNotes };
            });
            return fallbackId;
        }
    },

    createFolder: async (
        name: string,
        parentId?: string | null,
        extraMeta?: Record<string, unknown>
    ): Promise<string> => {
        const state = get();
        const folderColor = '#3b82f6';
        const targetParentId =
            parentId !== undefined ? parentId : state.activeParentId || null;
        const folderMetadata = { title: name, color: folderColor, ...extraMeta };
        const extraSafe = typeof extraMeta?.safe === 'string' ? extraMeta.safe : undefined;

        if (!state.privateKey || !state.publicKey) {
            const fallbackId = crypto.randomUUID();
            const fallbackFolder: DataItem = {
                id: fallbackId,
                title: name,
                type: 'folder',
                parent_id: targetParentId,
                color: folderColor,
                ...(extraMeta ? { metadata: folderMetadata } : {}),
                ...(extraSafe ? { safe: extraSafe } : {}),
            };
            set((s) => {
                const nextNotes: DataItem[] = [...s.notes, fallbackFolder];
                saveNotesToOfflineCache(nextNotes);
                return { notes: nextNotes };
            });
            return fallbackId;
        }

        try {
            const cryptoLib = await import('@/lib/crypto');
            const meta = { title: name, parent_id: targetParentId, color: folderColor };
            const securedMeta = await cryptoLib.encryptMetadata(meta, state.publicKey);

            const res = await apiFetch('/api/v1/files', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    type: 'folder',
                    parent_id: targetParentId,
                    public_meta: {},
                    metadata: folderMetadata,
                    secured_meta: securedMeta,
                    visibility: 'private',
                }),
            });

            if (!res.ok) throw new Error('Backend failed to create folder');
            const newFolder = (await res.json()) as { id: string; secured_meta?: string; [key: string]: unknown };

            const decFolder: DataItem = {
                id: newFolder.id,
                title: name,
                type: 'folder',
                size: 0,
                updated_at: new Date().toISOString(),
                secured_meta: newFolder.secured_meta,
                share_status: 'owner',
                visibility: 'private',
                parent_id: targetParentId,
                color: folderColor,
                metadata: folderMetadata,
                ...(extraSafe ? { safe: extraSafe } : {}),
            };

            set((s) => {
                const nextNotes = [...s.notes, decFolder];
                saveNotesToOfflineCache(nextNotes);
                return {
                    notes: nextNotes,
                    metadataCache: {
                        ...s.metadataCache,
                        [newFolder.id]: { title: name, color: folderColor, parent_id: targetParentId, ...extraMeta },
                    },
                };
            });

            return newFolder.id;
        } catch (e) {
            console.error('Failed to create folder on server', e);
            const fallbackId = crypto.randomUUID();
            const fallbackFolder: DataItem = {
                id: fallbackId,
                title: name,
                type: 'folder',
                parent_id: targetParentId,
                color: folderColor,
                ...(extraMeta ? { metadata: folderMetadata } : {}),
                ...(extraSafe ? { safe: extraSafe } : {}),
            };
            set((s) => {
                const nextNotes = [...s.notes, fallbackFolder];
                saveNotesToOfflineCache(nextNotes);
                return { notes: nextNotes };
            });
            return fallbackId;
        }
    },

    insertMentionIntoNote: (
        noteId: string,
        targetId: string,
        title: string
    ): void => {
        if (typeof window !== 'undefined') {
            window.dispatchEvent(
                new CustomEvent('dataStore:insertMention', {
                    detail: { noteId, targetId, title },
                })
            );
        }
    },
});
