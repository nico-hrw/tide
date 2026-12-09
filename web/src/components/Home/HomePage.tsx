"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useDataStore } from "@/store/useDataStore";
import { useAIStore, type AIReportGradient } from "@/store/useAIStore";
import { followActivityLink, type ActivityNavigationHandlers } from "@/lib/activity/navigate";
import type { ActivityLink } from "@/lib/activity/types";
import { ActivityFeed } from "./ActivityFeed";
import { HomeHero } from "./HomeHero";
import { ProposalBatchReview } from "./ProposalBatchReview";
import { selectImportantTasks, summarizeEvents, summarizeTasks, type HomeEvent } from "./homeSummary";

const DEFAULT_DIAGONAL_GRADIENT =
    "linear-gradient(135deg, rgba(59, 130, 246, 0.11) 0%, rgba(99, 102, 241, 0.08) 38%, rgba(251, 146, 60, 0.07) 68%, transparent 100%)";

function buildLinearGradientStops(colors: readonly string[], angle: number, pct: number): string {
    if (colors.length === 1) {
        return `linear-gradient(${angle}deg, color-mix(in srgb, ${colors[0]} ${pct}%, transparent) 0%, transparent 78%)`;
    }
    const stops = colors.map((c, i) => {
        const stopPct = Math.round((i / (colors.length - 1)) * 78);
        return `color-mix(in srgb, ${c} ${pct}%, transparent) ${stopPct}%`;
    });
    return `linear-gradient(${angle}deg, ${stops.join(", ")}, transparent 100%)`;
}

/** Builds a diagonal CSS linear-gradient wash from an optional AI report gradient config or color list. */
export function buildDiagonalGradientStyle(gradient?: AIReportGradient): string {
    if (!gradient) return DEFAULT_DIAGONAL_GRADIENT;

    if (Array.isArray(gradient)) {
        const colors = gradient.filter((c): c is string => typeof c === "string" && c.trim().length > 0);
        if (colors.length === 0) return DEFAULT_DIAGONAL_GRADIENT;
        return buildLinearGradientStops(colors, 135, 11);
    }

    const angle = typeof gradient.angle === "number" && Number.isFinite(gradient.angle) ? gradient.angle : 135;
    const opacity =
        typeof gradient.opacity === "number" && Number.isFinite(gradient.opacity)
            ? Math.max(0.04, Math.min(0.35, gradient.opacity))
            : 0.11;
    const pct = Math.round(opacity * 100);
    const colors = [gradient.from, gradient.via, gradient.to].filter((c): c is string => Boolean(c && c.trim()));
    if (colors.length === 0) return DEFAULT_DIAGONAL_GRADIENT;
    return buildLinearGradientStops(colors, angle, pct);
}

export interface HomePageProps {
    userName?: string;
    events: readonly HomeEvent[];
    navigation: ActivityNavigationHandlers;
}

/** Start page: atmospheric header, integrated greeting + briefing, colored bubbles, AI reviews, and activity feed. */
export default function HomePage({ userName, events, navigation }: HomePageProps) {
    const { tasks, notes, activeSafes, enabledExtensions } = useDataStore(
        useShallow((s) => ({
            tasks: s.tasks,
            notes: s.notes,
            activeSafes: s.activeSafes,
            enabledExtensions: s.enabledExtensions,
        })),
    );
    const {
        batches,
        latestReport,
        fetchProposals,
        fetchLatestReport,
        acceptProposal,
        rejectProposal,
        acceptBatch,
        rejectBatch,
        deleteReport,
    } = useAIStore(
        useShallow((s) => ({
            batches: s.batches,
            latestReport: s.latestReport,
            fetchProposals: s.fetchProposals,
            fetchLatestReport: s.fetchLatestReport,
            acceptProposal: s.acceptProposal,
            rejectProposal: s.rejectProposal,
            acceptBatch: s.acceptBatch,
            rejectBatch: s.rejectBatch,
            deleteReport: s.deleteReport,
        })),
    );
    const pluginSources = useMemo(() => (enabledExtensions.includes("mail") ? [{ source: "mail", label: "Mail" }] : []), [enabledExtensions]);

    useEffect(() => {
        void fetchProposals();
        void fetchLatestReport();
    }, [fetchProposals, fetchLatestReport]);

    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        const id = setInterval(() => setNow(new Date()), 60_000);
        return () => clearInterval(id);
    }, []);

    const eventSummary = useMemo(() => summarizeEvents(events, now), [events, now]);
    const taskSummary = useMemo(() => summarizeTasks(tasks, activeSafes, now), [tasks, activeSafes, now]);
    const importantTasks = useMemo(() => selectImportantTasks(tasks, activeSafes, now, 4), [tasks, activeSafes, now]);
    const follow = (link: ActivityLink) => { followActivityLink(link, navigation); };

    return (
        <div className="relative h-full overflow-y-auto" data-testid="home-page">
            {/* Atmospheric watercolor gradient wash at the top, fading smoothly into the page */}
            <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-[680px]"
                style={{
                    background: buildDiagonalGradientStyle(latestReport?.metadata?.gradient),
                    maskImage: "radial-gradient(ellipse 110% 90% at 15% 0%, black 0%, rgba(0,0,0,0.4) 45%, transparent 78%)",
                    WebkitMaskImage: "radial-gradient(ellipse 110% 90% at 15% 0%, black 0%, rgba(0,0,0,0.4) 45%, transparent 78%)",
                }}
            />

            <div className="relative mx-auto max-w-[1200px] px-6 pb-16 pt-16 min-[1100px]:px-10 min-[1100px]:pt-20">
                <HomeHero
                    userName={userName}
                    now={now}
                    eventSummary={eventSummary}
                    taskSummary={taskSummary}
                    importantTasks={importantTasks}
                    report={latestReport}
                    batches={batches}
                    onDismissReport={deleteReport}
                    onOpenNote={navigation.openNote}
                    onOpenView={navigation.openView}
                />

                <ProposalBatchReview
                    batches={batches}
                    onAcceptProposal={acceptProposal}
                    onRejectProposal={rejectProposal}
                    onAcceptBatch={acceptBatch}
                    onRejectBatch={rejectBatch}
                    onOpenNote={navigation.openNote}
                />

                <ActivityFeed notes={notes} tasks={tasks} pluginSources={pluginSources} onFollow={follow} />
            </div>
        </div>
    );
}
