"use client";

import React, { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Search } from "lucide-react";
import { activityDayLabel, groupActivitiesByDay } from "@/lib/activity/dates";
import { ACTIVITY_LOG_EVENT, readNoteLog } from "@/lib/activity/localLog";
import { deriveLocalActivities, mergeActivities } from "@/lib/activity/localSources";
import type { Activity, ActivityLink } from "@/lib/activity/types";
import { useActivityStore, type ActivityTab } from "@/store/useActivityStore";
import type { DataItem, TaskItem } from "@/store/slices/types";
import { ActivityItem } from "./ActivityItem";

interface TabDef {
    key: ActivityTab;
    label: string;
}

const titleCase = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** A plugin that is switched on gets its tab even before it has reported anything. */
export interface PluginSource {
    source: string;
    label: string;
}

export function ActivityFeed({
    notes, tasks, pluginSources = [], onFollow,
}: {
    notes: readonly DataItem[];
    tasks: readonly TaskItem[];
    pluginSources?: readonly PluginSource[];
    onFollow: (link: ActivityLink) => void;
}) {
    const { items, sources, tab, query, nextCursor, unreadCount, loading, loadingMore, error, loaded } = useActivityStore();
    const { load, loadMore, setTab, setQuery, markRead, markAllRead, archive, remove } = useActivityStore.getState();

    useEffect(() => { void load(); }, [load]);

    // Search box: typing waits a moment before it asks the server.
    const [searchInput, setSearchInput] = useState(query);
    useEffect(() => {
        const t = window.setTimeout(() => { void setQuery(searchInput); }, 300);
        return () => window.clearTimeout(t);
    }, [searchInput, setQuery]);

    // The note log changes when the user edits, shares or deletes something.
    const [logTick, setLogTick] = useState(0);
    useEffect(() => {
        const bump = () => setLogTick((n) => n + 1);
        window.addEventListener(ACTIVITY_LOG_EVENT, bump);
        return () => window.removeEventListener(ACTIVITY_LOG_EVENT, bump);
    }, []);

    const local = useMemo(() => {
        const all = deriveLocalActivities(notes, tasks, readNoteLog());
        const q = query.toLowerCase();
        return q ? all.filter((a) => `${a.title} ${a.summary ?? ""}`.toLowerCase().includes(q)) : all;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [notes, tasks, query, logTick]);

    const tabs = useMemo<TabDef[]>(() => {
        const out: TabDef[] = [{ key: "all", label: "Alle" }];
        const seen = new Set<string>();
        for (const s of sources) { seen.add(s.source); out.push({ key: `source:${s.source}`, label: s.source_label || titleCase(s.source) }); }
        for (const p of pluginSources) if (!seen.has(p.source)) out.push({ key: `source:${p.source}`, label: p.label });
        if (local.some((a) => a.category === "note")) out.push({ key: "local:note", label: "Notizen" });
        if (local.some((a) => a.category === "task")) out.push({ key: "local:task", label: "Aufgaben" });
        return out;
    }, [sources, pluginSources, local]);

    const visible = useMemo<Activity[]>(() => {
        if (tab.startsWith("local:")) return local.filter((a) => a.category === tab.slice("local:".length));
        if (tab === "all") return mergeActivities(items, local);
        return items;
    }, [tab, items, local]);

    const groups = useMemo(() => groupActivitiesByDay(visible), [visible]);
    const now = new Date();
    const showMore = nextCursor !== null && !tab.startsWith("local:");

    return (
        <section aria-label="Aktivität" className="mt-9 border-t border-t2-line pt-[26px]">
            <div className="mb-4 flex items-center justify-between gap-4">
                <h2 className="text-[20px] font-semibold tracking-[-0.01em] text-t2-ink">Aktivität</h2>
                <label className="relative block w-56 max-w-[50%]">
                    <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-t2-ink-3" aria-hidden="true" />
                    <input
                        type="search"
                        value={searchInput}
                        onChange={(e) => setSearchInput(e.target.value)}
                        placeholder="Aktivitäten durchsuchen"
                        aria-label="Aktivitäten durchsuchen"
                        className="w-full rounded-lg border border-t2-line bg-transparent py-1.5 pl-8 pr-3 text-[13px] text-t2-ink outline-none placeholder:text-t2-ink-3 focus:border-t2-ink-3"
                    />
                </label>
            </div>

            {unreadCount > 0 && (
                <div className="mb-2 text-right">
                    <button type="button" onClick={() => void markAllRead()} className="cursor-pointer text-[13px] font-medium text-t2-blue hover:underline">
                        {unreadCount} ungelesen · Alle als gelesen markieren
                    </button>
                </div>
            )}

            {tabs.length > 1 && (
                <div role="tablist" aria-label="Aktivitäten filtern" className="mb-3.5 flex flex-wrap gap-x-6">
                    {tabs.map((t) => (
                        <button
                            key={t.key}
                            role="tab"
                            type="button"
                            aria-selected={tab === t.key}
                            onClick={() => void setTab(t.key)}
                            className={`relative cursor-pointer py-1.5 text-[14px] transition-colors ${
                                tab === t.key ? "font-semibold text-t2-ink" : "text-t2-ink-3 hover:text-t2-ink"
                            }`}
                        >
                            {t.label}
                            {tab === t.key && (
                                <motion.span
                                    layoutId="activity-tab-underline"
                                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                                    aria-hidden="true"
                                    className="absolute bottom-0 left-0 right-0 h-[2px] bg-t2-ink"
                                />
                            )}
                        </button>
                    ))}
                </div>
            )}

            {error && !loading && <p className="mb-3 text-[13px] text-t2-ink-3">Aktivitäten konnten nicht geladen werden. {error}</p>}

            {groups.map((g) =>
                g.items.map((a, idx) => (
                    <ActivityItem
                        key={a.id}
                        activity={a}
                        dayLabel={idx === 0 ? activityDayLabel(g.day, now) : null}
                        onFollow={onFollow}
                        onSetRead={(id, read) => void markRead(id, read)}
                        onArchive={(id) => void archive(id)}
                        onRemove={(id) => void remove(id)}
                    />
                )),
            )}

            {loaded && !loading && visible.length === 0 && !error && (
                <p className="py-6 text-[13px] text-t2-ink-3">
                    {query ? `Nichts gefunden für „${query}“.` : "Noch keine Aktivitäten. Plugins wie Mail melden hier Neuigkeiten, sobald es etwas Neues gibt."}
                </p>
            )}
            {!loaded && loading && <p className="py-6 text-[13px] text-t2-ink-3">Lade Aktivitäten …</p>}

            {showMore && (
                <div className="pb-10 pt-2 text-center">
                    <button type="button" disabled={loadingMore} onClick={() => void loadMore()} className="cursor-pointer text-[13px] font-medium text-t2-blue hover:underline disabled:opacity-50">
                        {loadingMore ? "Lade …" : "Ältere anzeigen"}
                    </button>
                </div>
            )}
        </section>
    );
}
