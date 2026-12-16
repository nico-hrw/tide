import { apiFetch } from '@/lib/api';
import * as cryptoLib from '@/lib/crypto';
import { useDataStore } from '@/store/useDataStore';

export interface FileItem {
    id: string;
    type: string;
    title: string;
    parent_id?: string | null;
    metadata?: Record<string, unknown>;
    secured_meta?: string;
    version?: number;
    safe?: string;
}

const WEEKDAY_SHORT_DE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'] as const;
const MONTHS_DE = [
    'Januar',
    'Februar',
    'März',
    'April',
    'Mai',
    'Juni',
    'Juli',
    'August',
    'September',
    'Oktober',
    'November',
    'Dezember',
] as const;

let activeSyncPromise: Promise<void> | null = null;
const JOURNAL_SYNC_LOCK_KEY = 'tide_journal_sync_lock';
const JOURNAL_LOCK_TTL_MS = 15_000;

async function ensureDirectoryLoaded(parentId: string | null): Promise<void> {
    const dirKey = parentId === null ? 'root' : parentId;
    const waitUntilNotFetching = async () => {
        let attempts = 0;
        while (useDataStore.getState().fetchingDirectories.has(dirKey) && attempts < 100) {
            await new Promise((r) => setTimeout(r, 50));
            attempts++;
        }
    };
    await waitUntilNotFetching();
    if (!useDataStore.getState().loadedDirectories.has(dirKey)) {
        await useDataStore.getState().fetchDirectory(parentId);
        await waitUntilNotFetching();
    }
}

async function trashEmptyFolder(folderId: string): Promise<void> {
    const res = await apiFetch(`/api/v1/files/${encodeURIComponent(folderId)}`, { method: 'DELETE' });
    if (res.ok || res.status === 404) {
        useDataStore.setState((s) => ({
            notes: s.notes.filter((f) => f.id !== folderId),
        }));
    }
}

function isValidDateStr(dateStr: string): boolean {
    return /^\d{4}-\d{2}-\d{2}$/.test(dateStr);
}

function toLocalDateStr(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function parseLocalDate(dateStr: string): Date {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d);
}

function addDays(dateStr: string, days: number): string {
    const date = parseLocalDate(dateStr);
    date.setDate(date.getDate() + days);
    return toLocalDateStr(date);
}

function getISOWeekInfo(dateStr: string): { isoYear: number; isoWeek: number } {
    const [y, m, d] = dateStr.split('-').map(Number);
    const utc = new Date(Date.UTC(y, m - 1, d));
    const dayNum = utc.getUTCDay() || 7;
    utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
    const isoYear = utc.getUTCFullYear();
    const yearStart = new Date(Date.UTC(isoYear, 0, 1));
    const isoWeek = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
    return { isoYear, isoWeek };
}

function isSameISOWeek(a: string, b: string): boolean {
    const wa = getISOWeekInfo(a);
    const wb = getISOWeekInfo(b);
    return wa.isoYear === wb.isoYear && wa.isoWeek === wb.isoWeek;
}

export function isJournalRootFolder(file: FileItem): boolean {
    return (
        file.type === 'folder' &&
        (file.metadata?.journalRole === 'root' ||
            (file.parent_id === null && file.title === 'Journal'))
    );
}

export function getJournalDateForFile(file: FileItem | undefined): string | null {
    return typeof file?.metadata?.journalDate === 'string'
        ? file.metadata.journalDate
        : null;
}

export function formatJournalNoteTitle(dateStr: string, todayStr: string): string {
    if (dateStr === todayStr) {
        return 'Heute';
    }
    const [, mm, dd] = dateStr.split('-');
    if (isSameISOWeek(dateStr, todayStr) || dateStr === addDays(todayStr, 1)) {
        const wd = WEEKDAY_SHORT_DE[parseLocalDate(dateStr).getDay()];
        return `${wd}, ${dd}.${mm}.`;
    }
    return `${dd}.${mm}.`;
}

export function createJournalTaskListDoc(journalDate: string): {
    type: 'doc';
    content: [
        { type: 'journalTaskList'; attrs: { journalDate: string } },
        { type: 'paragraph' },
    ];
} {
    return {
        type: 'doc',
        content: [
            { type: 'journalTaskList', attrs: { journalDate } },
            { type: 'paragraph' },
        ],
    };
}

async function ensureSubfolder(
    parentId: string,
    title: string,
    matcher: (file: FileItem) => boolean,
    extraMeta: Record<string, unknown>
): Promise<string> {
    const findExisting = () =>
        useDataStore
            .getState()
            .notes.find(
                (f) => f.type === 'folder' && (f.parent_id ?? null) === parentId && matcher(f)
            );

    let existing = findExisting();
    if (existing) return existing.id;

    await ensureDirectoryLoaded(parentId);
    existing = findExisting();
    if (existing) return existing.id;

    return useDataStore.getState().createFolder(title, parentId, extraMeta);
}

async function ensureArchiveWeekFolder(
    archiveFolderId: string,
    journalDate: string
): Promise<string> {
    const yearKey = journalDate.slice(0, 4);
    const yearFolderId = await ensureSubfolder(
        archiveFolderId,
        yearKey,
        (f) => f.metadata?.journalKey === yearKey || f.title === yearKey,
        { journalRole: 'year', journalKey: yearKey, safe: 'main' }
    );

    const monthIndex = Number(journalDate.slice(5, 7)) - 1;
    const monthTitle = MONTHS_DE[monthIndex] ?? journalDate.slice(5, 7);
    const monthKey = journalDate.slice(0, 7);
    const monthFolderId = await ensureSubfolder(
        yearFolderId,
        monthTitle,
        (f) => f.metadata?.journalKey === monthKey || f.title === monthTitle,
        { journalRole: 'month', journalKey: monthKey, safe: 'main' }
    );

    const { isoYear, isoWeek } = getISOWeekInfo(journalDate);
    const weekPad = String(isoWeek).padStart(2, '0');
    const weekTitle = `KW ${weekPad}`;
    const weekKey = `${isoYear}-W${weekPad}`;
    return ensureSubfolder(
        monthFolderId,
        weekTitle,
        (f) => f.metadata?.journalKey === weekKey || f.title === weekTitle,
        { journalRole: 'week', journalKey: weekKey, safe: 'main' }
    );
}

async function runJournalSync(): Promise<void> {
    const initial = useDataStore.getState();
    const { myId, publicKey, createFolder, createNote, updateFile } = initial;
    if (!myId || !publicKey) return;

    if (typeof window !== 'undefined') {
        try {
            const raw = localStorage.getItem(JOURNAL_SYNC_LOCK_KEY);
            if (raw && Date.now() - Number(raw) < JOURNAL_LOCK_TTL_MS) return;
            localStorage.setItem(JOURNAL_SYNC_LOCK_KEY, String(Date.now()));
        } catch { /* ignore storage errors */ }
    }

    try {
        await ensureDirectoryLoaded(null);

        const todayStr = toLocalDateStr(new Date());
        const tomorrowStr = addDays(todayStr, 1);

        const allRoots = useDataStore
            .getState()
            .notes.filter((f) => isJournalRootFolder(f));
        for (const root of allRoots) {
            await ensureDirectoryLoaded(root.id);
        }

        let journalRootId: string;
        if (allRoots.length === 0) {
            journalRootId = await createFolder('Journal', null, { journalRole: 'root', safe: 'main' });
        } else {
            const sortedRoots = [...allRoots].sort((a, b) => {
                const aChildren = useDataStore.getState().notes.filter((f) => f.parent_id === a.id).length;
                const bChildren = useDataStore.getState().notes.filter((f) => f.parent_id === b.id).length;
                if (bChildren !== aChildren) return bChildren - aChildren;
                return a.id.localeCompare(b.id);
            });
            journalRootId = sortedRoots[0].id;

            // Clean up any duplicate Journal folders created by earlier race conditions
            for (const dupRoot of sortedRoots.slice(1)) {
                await ensureDirectoryLoaded(dupRoot.id);
                const dupChildren = useDataStore.getState().notes.filter((f) => f.parent_id === dupRoot.id);
                for (const child of dupChildren) {
                    if (child.type === 'folder' && (child.metadata?.journalRole === 'archive' || child.title === 'Archiv')) {
                        await ensureDirectoryLoaded(child.id);
                        const archChildren = useDataStore.getState().notes.filter((f) => f.parent_id === child.id);
                        if (archChildren.length === 0) {
                            await trashEmptyFolder(child.id);
                            continue;
                        }
                    }
                    const moveRes = await apiFetch(`/api/v1/files/${child.id}`, {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ parent_id: journalRootId }),
                    });
                    if (moveRes.ok) {
                        updateFile(child.id, { parent_id: journalRootId });
                    }
                }
                const remaining = useDataStore.getState().notes.filter((f) => f.parent_id === dupRoot.id);
                if (remaining.length === 0) {
                    await trashEmptyFolder(dupRoot.id);
                }
            }
        }

        await ensureDirectoryLoaded(journalRootId);

        const archiveFolderId = await ensureSubfolder(
            journalRootId,
            'Archiv',
            (f) => f.metadata?.journalRole === 'archive' || f.title === 'Archiv',
            { journalRole: 'archive', safe: 'main' }
        );

        for (const dateStr of [todayStr, tomorrowStr]) {
            const exists = useDataStore
                .getState()
                .notes.some((f) => f.type === 'note' && getJournalDateForFile(f) === dateStr);
            if (!exists) {
                await createNote(
                    formatJournalNoteTitle(dateStr, todayStr),
                    createJournalTaskListDoc(dateStr),
                    journalRootId,
                    { journalRole: 'day', journalDate: dateStr, safe: 'main' }
                );
            }
        }

        const dailyNotes = useDataStore
            .getState()
            .notes.filter((f) => f.type === 'note' && getJournalDateForFile(f) !== null);

        for (const note of dailyNotes) {
            const journalDate = getJournalDateForFile(note);
            if (!journalDate || !isValidDateStr(journalDate)) continue;

            let targetParentId: string | undefined;
            if (journalDate === todayStr || journalDate === tomorrowStr) {
                targetParentId = journalRootId;
            } else if (journalDate < todayStr) {
                targetParentId = await ensureArchiveWeekFolder(archiveFolderId, journalDate);
            }

            if (targetParentId !== undefined && (note.parent_id ?? null) !== targetParentId) {
                const moveRes = await apiFetch(`/api/v1/files/${note.id}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ parent_id: targetParentId }),
                });
                if (moveRes.ok) {
                    updateFile(note.id, { parent_id: targetParentId });
                }
            }

            const expectedTitle = formatJournalNoteTitle(journalDate, todayStr);
            if (note.title !== expectedTitle) {
                const secured_meta = await cryptoLib.encryptMetadata(
                    { title: expectedTitle, isLocked: false },
                    publicKey
                );
                const existingMeta =
                    note.metadata && typeof note.metadata === 'object' ? note.metadata : {};
                const nextMetadata = { ...existingMeta, title: expectedTitle };
                const renameRes = await apiFetch('/api/v1/files/' + note.id, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        secured_meta,
                        metadata: nextMetadata,
                    }),
                });
                if (renameRes.ok) {
                    updateFile(note.id, {
                        title: expectedTitle,
                        metadata: nextMetadata,
                        secured_meta,
                    });
                }
            }
        }
    } finally {
        if (typeof window !== 'undefined') {
            try {
                localStorage.removeItem(JOURNAL_SYNC_LOCK_KEY);
            } catch { /* ignore */ }
        }
    }
}

export function ensureJournalSynced(): Promise<void> {
    if (activeSyncPromise) return activeSyncPromise;
    activeSyncPromise = runJournalSync().finally(() => {
        activeSyncPromise = null;
    });
    return activeSyncPromise;
}
