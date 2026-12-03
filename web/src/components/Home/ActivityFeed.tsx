"use client";

import React, { useEffect, useMemo } from "react";
import { activityDayLabel, groupActivitiesByDay } from "@/lib/activity/dates";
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

export function ActivityFeed({
    notes, tasks, onFollow,
}: {
    notes: readonly DataItem[];
    tasks: readonly TaskItem[];
    onFollow: (link: ActivityLink) => void;
}) {
    const { items, sources, tab, nextCursor, unreadCount, loading, loadingMore, error, loaded } = useActivityStore();
    const { load, loadMore, setTab, markRead, markAllRead, archive, remove } = useActivityStore.getState();

    useEffect(() => { void load(); }, [load]);

    const local = useMemo(() => deriveLocalActivities(notes, tasks), [notes, tasks]);

    const tabs = useMemo<TabDef[]>(() => {
        const out: TabDef[] = [{ key: "all", label: "Alle" }];
        for (const s of sources) out.push({ key: `source:${s.source}`, label: s.source_label || titleCase(s.source) });
        if (local.some((a) => a.category === "note")) out.push({ key: "local:note", label: "Notizen" });
        if (local.some((a) => a.category === "task")) out.push({ key: "local:task", label: "Aufgaben" });
        return out;
    }, [sources, local]);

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
            <div className="mb-4 flex items-baseline justify-between">
                <h2 className="text-[20px] font-semibold tracking-[-0.01em] text-t2-ink">Aktivität</h2>
                {unreadCount > 0 && (
                    <button type="button" onClick={() => void markAllRead()} className="cursor-pointer text-[13px] font-medium text-t2-blue hover:underline">
                        {unreadCount} ungelesen · Alle als gelesen markieren
                    </button>
                )}
            </div>

            {tabs.length > 1 && (
                <div role="tablist" aria-label="Aktivitäten filtern" className="mb-3.5 flex flex-wrap gap-x-6">
                    {tabs.map((t) => (
                        <button
                            key={t.key}
                            role="tab"
                            type="button"
                            aria-selected={tab === t.key}
                            onClick={() => void setTab(t.key)}
                            className={`cursor-pointer border-b-2 py-1.5 text-[14px] ${
                                tab === t.key ? "border-t2-ink font-semibold text-t2-ink" : "border-transparent text-t2-ink-3 hover:text-t2-ink"
                            }`}
                        >
                            {t.label}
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
                    Noch keine Aktivitäten. Plugins wie Mail melden hier Neuigkeiten, sobald es etwas Neues gibt.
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
