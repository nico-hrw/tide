"use client";

import { useState, useEffect } from "react";
import { askConfirm, notifyError } from '@/lib/feedback';
import { useRouter } from "next/navigation";
import * as cryptoLib from "@/lib/crypto";
import { apiFetch, clearAllSessionData } from "@/lib/api";
import { getMasterKey, storeMasterKey, purgeLegacyKeys } from "@/lib/keyStorage";
import { format } from "date-fns";
import CalendarView from "@/components/Calendar/CalendarView";
import { ScheduleEventData } from "@/components/Calendar/ScheduleModal";
import { useDataStore } from "@/store/useDataStore";
import { createTargetSafe } from "@/lib/todoSafes";
import CloudStatusBanner from "@/components/CloudStatusBanner";
import "./calendar.css";

interface CalendarEvent {
    id: string;
    title: string;
    start: string;
    end: string;
    description?: string;
    color?: string;
    recurrence?: 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';
    recurrence_rule?: string;
    recurrence_end?: string;
    exdates?: string[];
    completed_dates?: string[];
    is_task?: boolean;
    is_completed?: boolean;
    is_cancelled?: boolean;
    shading?: number;
    parent_id?: string | null;
}

interface DecryptedFile {
    id: string;
    title: string;
    type: string;
    color?: string;
    isGroup?: boolean;
    effect?: string;
}

export default function CalendarPage() {
    const router = useRouter();
    const [privateKey, setPrivateKey] = useState<CryptoKey | null>(null);
    const [events, setEvents] = useState<CalendarEvent[]>([]);
    const [folders, setFolders] = useState<DecryptedFile[]>([]);
    const [status, setStatus] = useState("loading");
    const [myId, setMyId] = useState("");
    const [editingEventId, setEditingEventId] = useState<string | null>(null);
    const [currentViewDate, setCurrentViewDate] = useState(new Date());

    // 1. Restore Session
    useEffect(() => {
        let cancelled = false;
        const restoreSession = async () => {
            try {
                const email = sessionStorage.getItem("tide_user_email") || localStorage.getItem("tide_user_email");
                let importedPrivateKey = await getMasterKey();
                if (!importedPrivateKey) {
                    const legacyKeyJwkStr =
                        sessionStorage.getItem("tide_session_key") || localStorage.getItem("tide_session_key");
                    if (legacyKeyJwkStr) {
                        try {
                            importedPrivateKey = await window.crypto.subtle.importKey(
                                "jwk",
                                JSON.parse(legacyKeyJwkStr) as JsonWebKey,
                                { name: "RSA-OAEP", hash: "SHA-256" },
                                true,
                                ["decrypt"]
                            );
                            if (importedPrivateKey) {
                                await storeMasterKey(importedPrivateKey);
                            }
                        } catch (e) {
                            console.error("Failed to migrate legacy session key", e);
                        }
                    }
                }
                purgeLegacyKeys();
                if (cancelled) return;

                if (!email || !importedPrivateKey) {
                    await clearAllSessionData({ callServerLogout: false });
                    if (!cancelled) router.push("/auth");
                    return;
                }

                setPrivateKey(importedPrivateKey);
                const storedId = sessionStorage.getItem("tide_user_id") || localStorage.getItem("tide_user_id");
                if (storedId) setMyId(storedId);
                setStatus("ready");
            } catch (err) {
                console.error("Session restore failed:", err);
                await clearAllSessionData({ callServerLogout: false });
                if (!cancelled) router.push("/auth");
            }
        };
        void restoreSession();
        return () => {
            cancelled = true;
        };
    }, [router]);

    const loadData = async () => {
        if (!privateKey) return;
        try {
            // Fetch Events AND Folders
            // We can fetch all files or make parallel requests. Parallel is cleaner.
            const urlEvents = myId ? `/api/v1/files?type=event&user_id=${myId}` : "/api/v1/files?type=event";
            const urlFolders = myId ? `/api/v1/files?type=folder&user_id=${myId}` : "/api/v1/files?type=folder";

            const [resEvents, resFolders] = await Promise.all([
                apiFetch(urlEvents),
                apiFetch(urlFolders)
            ]);

            if (!resEvents.ok || !resFolders.ok) throw new Error("Failed to fetch data");

            const eventFiles = await resEvents.json().catch(() => []);
            const folderFiles = await resFolders.json().catch(() => []);

            // Decrypt Events
            const decryptedEvents: CalendarEvent[] = [];
            for (const f of eventFiles) {
                try {
                    if (f.version >= 2 && f.metadata) {
                        const meta = f.metadata;
                        decryptedEvents.push({
                            id: f.id,
                            title: (meta.title as string) || "Untitled Event",
                            start: (meta.start as string),
                            end: (meta.end as string),
                            description: (meta.description as string) || "",
                            color: (meta.color as string),
                            recurrence_rule: meta.recurrence_rule as string,
                            recurrence_end: meta.recurrence_end as string,
                            exdates: meta.exdates as string[],
                            completed_dates: meta.completed_dates as string[],
                            is_task: !!meta.is_task,
                            is_completed: !!meta.is_completed,
                            is_cancelled: !!meta.is_cancelled,
                            parent_id: f.parent_id
                        });
                    } else if (f.secured_meta) {
                        const meta = await cryptoLib.decryptMetadata(f.secured_meta, privateKey);
                        decryptedEvents.push({
                            id: f.id,
                            title: (meta.title as string) || "Untitled Event",
                            start: (meta.start as string),
                            end: (meta.end as string),
                            description: (meta.description as string),
                            color: (meta.color as string),
                            recurrence_rule: meta.recurrence_rule as string,
                            recurrence_end: meta.recurrence_end as string,
                            exdates: meta.exdates as string[],
                            completed_dates: meta.completed_dates as string[],
                            is_task: !!meta.is_task,
                            is_completed: !!meta.is_completed,
                            is_cancelled: !!meta.is_cancelled,
                            parent_id: f.parent_id
                        });
                    }
                } catch (e) {
                    console.error("Failed to decrypt event:", f.id);
                }
            }
            setEvents(decryptedEvents);

            // Decrypt Folders
            const decryptedFolders: DecryptedFile[] = [];
            for (const f of folderFiles) {
                try {
                    let meta: Record<string, unknown> | null = null;
                    if (f.version >= 2 && f.metadata) {
                        meta = typeof f.metadata === "string" ? JSON.parse(f.metadata) : f.metadata;
                    } else if (f.secured_meta) {
                        meta = await cryptoLib.decryptMetadata(f.secured_meta, privateKey);
                    }
                    if (meta) {
                        decryptedFolders.push({
                            id: f.id,
                            title: (meta.title as string) || "Untitled Folder",
                            type: "folder",
                            color: (meta.color as string),
                            isGroup: !!meta.isGroup,
                            effect: (meta.effect as string)
                        });
                    }
                } catch (e) {
                    console.error("Failed to decrypt folder:", f.id);
                }
            }
            setFolders(decryptedFolders);


        } catch (err) {
            console.error(err);
        }
    };

    // 2. Load Events on Init
    useEffect(() => {
        loadData();
    }, [privateKey, myId]);

    // 3. Create Event
    const handleEventCreate = async (start: Date, end: Date, isAllDay: boolean = false, extraMeta: any = {}): Promise<string | null> => {
        if (!privateKey) return null;

        const title = "New Event";
        try {
            const publicKeyStr = sessionStorage.getItem("tide_user_public_key");
            if (!publicKeyStr) { notifyError("Public Key missing."); return null; }
            const publicKey = await window.crypto.subtle.importKey(
                "spki", cryptoLib.base64ToArrayBuffer(publicKeyStr),
                { name: "RSA-OAEP", hash: "SHA-256" }, true, ["encrypt"]
            );

            const eventState = useDataStore.getState();
            const safe = extraMeta.safe ?? createTargetSafe(eventState.defaultSafe, eventState.activeSafes);
            const meta = {
                title: extraMeta.title || title,
                start: start.toISOString(),
                end: end.toISOString(),
                allDay: isAllDay,
                isLocked: false,
                color: extraMeta.color || "#3b82f6",
                ...extraMeta,
                safe,
            };

            const securedMeta = await cryptoLib.encryptMetadata(meta, publicKey);

            const res = await apiFetch("/api/v1/files", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    type: "event",
                    parent_id: null,
                    public_meta: {},
                    secured_meta: securedMeta, // Always include for title decryption on reload
                    version: 2,
                    metadata: {
                        has_custom_password: false,
                        safe: meta.safe,
                        title: meta.title || "New Event",
                        start: meta.start,
                        end: meta.end,
                        allDay: meta.allDay ?? false,
                        color: meta.color,
                        description: meta.description ?? ''
                    }
                })
            });

            if (!res.ok) throw new Error("Failed to create event");
            const newFile = await res.json();

            // Optimistic Update
            setEvents(prev => [...prev, {
                id: newFile.id,
                title: meta.title || "New Event",
                start: meta.start,
                end: meta.end,
                color: meta.color
            }]);

            // Open Modal immediately
            setEditingEventId(newFile.id);
            // Background reload
            loadData();
            return newFile.id;
        } catch (err) {
            console.error("Create event failed:", err);
            return null;
        }
    };

    // 4. Update Event (DnD)
    const handleEventUpdate = async (id: string, newStart: Date, newEnd: Date) => {
        const baseId = id.includes('_') ? id.split('_')[0] : id;
        await handleSaveEvent(baseId, { start: newStart.toISOString(), end: newEnd.toISOString() });
    };

    // 5. Rename (or full save)
    const handleEventRename = async (id: string, newTitle: string) => {
        await handleSaveEvent(id, { title: newTitle });
    };

    const handleSaveEvent = async (id: string, updates: Partial<CalendarEvent> & { parent_id?: string | null }) => {
        if (!privateKey) return;
        try {
            const publicKeyStr = sessionStorage.getItem("tide_user_public_key");
            if (!publicKeyStr) return;
            const publicKey = await window.crypto.subtle.importKey(
                "spki", cryptoLib.base64ToArrayBuffer(publicKeyStr),
                { name: "RSA-OAEP", hash: "SHA-256" }, true, ["encrypt"]
            );

            const isOccurrence = id.includes('_');
            const baseId = isOccurrence ? id.split('_')[0] : id;
            const event = events.find(e => e.id === baseId);
            if (!event) return;

            // Determine specific date key for this instance
            let occurrenceDateKey: string | null = null;
            if (isOccurrence) {
                const timestamp = parseInt(id.split('_')[1], 10);
                if (!isNaN(timestamp)) occurrenceDateKey = format(new Date(timestamp), "yyyy-MM-dd");
            } else if ((event as any).recurrence_rule && (event as any).recurrence_rule !== 'none') {
                occurrenceDateKey = format(new Date(event.start), "yyyy-MM-dd");
            }

            const isInstanceSpecific = occurrenceDateKey !== null;

            // Handle recurring cancellation & completion
            if (isInstanceSpecific) {
                if (updates.is_cancelled !== undefined) {
                    let exdates = [...((event as any).exdates || [])];
                    if (updates.is_cancelled) {
                        if (occurrenceDateKey && !exdates.includes(occurrenceDateKey)) exdates.push(occurrenceDateKey);
                    } else {
                        exdates = exdates.filter(d => d !== occurrenceDateKey);
                    }
                    (updates as any).exdates = exdates;
                    (updates as any).is_cancelled = (event as any).is_cancelled || false; // Keep series flag
                }
                if (updates.is_completed !== undefined) {
                    let completed = [...((event as any).completed_dates || [])];
                    if (updates.is_completed) {
                        if (occurrenceDateKey && !completed.includes(occurrenceDateKey)) completed.push(occurrenceDateKey);
                    } else {
                        completed = completed.filter(d => d !== occurrenceDateKey);
                    }
                    (updates as any).completed_dates = completed;
                    (updates as any).is_completed = (event as any).is_completed || false; // Keep series flag
                }
            }

            // Merge updates
            const updatedEvent = { ...event, ...updates };

            // Optimistic Update
            setEvents(prev => prev.map(e => e.id === baseId ? { ...e, ...updates } : e));

            const meta = {
                title: updatedEvent.title,
                start: updatedEvent.start,
                end: updatedEvent.end,
                color: updatedEvent.color,
                description: updatedEvent.description,
                recurrence_rule: (updatedEvent as any).recurrence_rule,
                recurrence_end: (updatedEvent as any).recurrence_end,
                exdates: (updatedEvent as any).exdates,
                completed_dates: (updatedEvent as any).completed_dates,
                is_task: (updatedEvent as any).is_task,
                is_completed: !!(updatedEvent as any).is_completed,
                is_cancelled: !!(updatedEvent as any).is_cancelled,
                isLocked: false
            };

            const securedMeta = await cryptoLib.encryptMetadata(meta, publicKey);

            const payload: any = {
                secured_meta: securedMeta, // Always set for reliable title decryption on reload
                is_task: !!meta.is_task,
                is_completed: !!meta.is_completed,
                exdates: meta.exdates || [],
                completed_dates: meta.completed_dates || []
            };

            try {
                const { encryptFileV2 } = await import('@/lib/cryptoV2');
                const contentString = JSON.stringify({
                    title: updatedEvent.title,
                    description: updatedEvent.description
                });
                
                const v2Result = await encryptFileV2(contentString, publicKey);
                
                payload.version = 2;
                payload.metadata = {
                    ...v2Result.metadata,
                    title: updatedEvent.title,
                    start: updatedEvent.start,
                    end: updatedEvent.end,
                    color: updatedEvent.color,
                    description: (updatedEvent as any).description || "",
                    recurrence_rule: (updatedEvent as any).recurrence_rule,
                    recurrence_end: (updatedEvent as any).recurrence_end,
                    exdates: (updatedEvent as any).exdates,
                    completed_dates: (updatedEvent as any).completed_dates,
                    is_task: (updatedEvent as any).is_task,
                    is_completed: !!(updatedEvent as any).is_completed,
                    is_cancelled: !!(updatedEvent as any).is_cancelled
                };
                payload.access_keys = { [sessionStorage.getItem("tide_user_id") || ""]: v2Result.encrypted_dek };
                payload.content_ciphertext = v2Result.content_ciphertext;
                // secured_meta is already set above — no override needed
            } catch (e) {
                console.error("V2 encryption failed", e);
            }

            if (updates.parent_id !== undefined) payload.parent_id = updates.parent_id === null ? '__none__' : updates.parent_id;

            const res = await apiFetch(`/api/v1/files/${baseId}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            });

            if (!res.ok) {
                // Revert on error
                loadData();
                throw new Error("Failed to update event");
            }
        } catch (err) {
            console.error("Update event failed:", err);
        }
    };

    const handleEventDelete = async (id: string, allInstances: boolean = false) => {
        const isOccurrence = id.includes('_');
        const baseId = isOccurrence ? id.split('_')[0] : id;

        // If it's a specific occurrence and we don't want to delete the whole series
        if (isOccurrence && !allInstances) {
            const occurrenceTimestamp = parseInt(id.split('_')[1], 10);
            if (isNaN(occurrenceTimestamp)) return;

            const occurrenceDate = new Date(occurrenceTimestamp);
            const occurrenceDateKey = format(occurrenceDate, "yyyy-MM-dd");

            const event = events.find(e => e.id === baseId);
            if (!event || (event as any).recurrence_rule === 'none') {
                // Not a recurring event, proceed with normal delete
                if (!(await askConfirm({ title: 'Termin löschen?', confirmLabel: 'Löschen', tone: 'danger' }))) return;
                try {
                    const res = await apiFetch(`/api/v1/files/${baseId}`, { method: "DELETE" });
                    if (!res.ok) throw new Error("Failed to delete");
                    setEvents(prev => prev.filter(e => e.id !== baseId));
                } catch (err) { console.error(err); }
                return;
            }

            // It's a recurring event, add to exdates
            const exdates = [...((event as any).exdates || []), occurrenceDateKey];
            await handleSaveEvent(baseId, { exdates: exdates } as any);
            return;
        }

        // Deleting the whole series
        if (!(await askConfirm({ title: 'Ganze Serie löschen?', message: 'Der Termin und alle künftigen Termine der Serie werden gelöscht.', confirmLabel: 'Löschen', tone: 'danger' }))) return;
        try {
            const res = await apiFetch(`/api/v1/files/${baseId}`, { method: "DELETE" });
            if (!res.ok) throw new Error("Failed to delete");
            setEvents(prev => prev.filter(e => e.id !== baseId));
            setEditingEventId(null);
        } catch (err) {
            console.error(err);
        }
    };

    const handleBack = () => {
        router.push("/");
    };

    const handleCreateEventGroup = async (title: string, color?: string, effect?: string) => {
        if (!privateKey) return;
        try {
            const publicKeyStr = sessionStorage.getItem("tide_user_public_key");
            if (!publicKeyStr) return;
            const publicKey = await window.crypto.subtle.importKey(
                "spki", cryptoLib.base64ToArrayBuffer(publicKeyStr),
                { name: "RSA-OAEP", hash: "SHA-256" }, true, ["encrypt"]
            );

            const storeState = useDataStore.getState();
            const safe = createTargetSafe(storeState.defaultSafe, storeState.activeSafes);
            const meta = { title, color: color || "#6366f1", effect: effect || "none", safe };
            const securedMeta = await cryptoLib.encryptMetadata(meta, publicKey);

            const res = await apiFetch("/api/v1/files", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    type: "folder",
                    public_meta: { isGroup: true },
                    secured_meta: securedMeta,
                    metadata: { title, isGroup: true, effect: meta.effect, color: meta.color, safe },
                    version: 2
                })
            });
            if (res.ok) {
                const newFolder = await res.json();
                setFolders(prev => [...prev, { id: newFolder.id, title, type: "folder", color }]);
                return newFolder.id;
            }
        } catch (e) { console.error(e); }
    };

    const handleScheduleApply = async (schedEvents: ScheduleEventData[], themeIdOrName: string, options?: { color?: string, effect?: string }) => {
        let targetThemeId = themeIdOrName;
        if (options) {
            targetThemeId = await handleCreateEventGroup(themeIdOrName, options.color, options.effect) || 'none';
        }

        for (const ev of schedEvents) {
            const baseDate = ev.dateOverride ? new Date(ev.dateOverride) : new Date();
            const [hStart, mStart] = ev.startTime.split(':').map(Number);
            const [hEnd, mEnd] = ev.endTime.split(':').map(Number);

            const start = new Date(baseDate);
            start.setHours(hStart || 9, mStart || 0, 0, 0);

            const end = new Date(baseDate);
            end.setHours(hEnd || 10, mEnd || 0, 0, 0);

            await handleEventCreate(start, end);
            // Full implementation would update the last created event with the rest of the meta
            // but for this standalone page a basic creation is enough.
        }
        loadData();
    };

    if (status === "loading") return <div className="p-8">Loading...</div>;

    const editingEvent = editingEventId ? events.find(e => e.id === editingEventId) : null;

    return (
        <div className="calendar-page">
            <CloudStatusBanner />
            <header className="calendar-header">
                <div className="calendar-header-left">
                    <button onClick={handleBack} className="calendar-btn calendar-btn-nav">
                        &larr; Back to Files
                    </button>
                    <h1 className="calendar-title">Calendar</h1>
                </div>
                <div>
                    <button
                        className="calendar-btn calendar-btn-primary"
                        onClick={() => handleEventCreate(new Date(), new Date(Date.now() + 3600000))}
                    >
                        + New Event
                    </button>
                </div>
            </header>

            <div className="flex-1 overflow-hidden">
                <CalendarView
                    events={events}
                    onEventCreate={handleEventCreate}
                    onEventUpdate={handleEventUpdate}
                    onEventRename={handleEventRename}
                    onEventDelete={handleEventDelete}
                    onEventSave={handleSaveEvent}
                    onEventClick={(id) => setEditingEventId(id || null)}
                    editingEventId={editingEventId}
                    date={currentViewDate}
                    onDateChange={setCurrentViewDate}
                    themes={folders}
                    onScheduleApply={handleScheduleApply}
                    onCreateEventGroup={handleCreateEventGroup}
                />
            </div>
        </div>
    );
}
