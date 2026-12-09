"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useDataStore } from "@/store/useDataStore";
import { useAIStore } from "@/store/useAIStore";
import { followActivityLink, type ActivityNavigationHandlers } from "@/lib/activity/navigate";
import type { ActivityLink } from "@/lib/activity/types";
import { ActivityFeed } from "./ActivityFeed";
import { HomeHero } from "./HomeHero";
import { ProposalBatchReview } from "./ProposalBatchReview";
import { summarizeEvents, summarizeTasks, type HomeEvent } from "./homeSummary";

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
    const follow = (link: ActivityLink) => { followActivityLink(link, navigation); };

    return (
        <div className="relative h-full overflow-y-auto" data-testid="home-page">
            {/* Atmospheric watercolor gradient wash at the top, fading smoothly into the page */}
            <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-[240px]"
                style={{
                    background:
                        "radial-gradient(ellipse 65% 95% at 18% 0%, rgba(59, 130, 246, 0.22), transparent 68%), radial-gradient(ellipse 55% 90% at 82% 5%, rgba(251, 146, 60, 0.16), transparent 66%), radial-gradient(ellipse 60% 80% at 50% 0%, rgba(99, 102, 241, 0.18), transparent 72%)",
                    maskImage: "linear-gradient(to bottom, black 25%, transparent 100%)",
                    WebkitMaskImage: "linear-gradient(to bottom, black 25%, transparent 100%)",
                }}
            />

            <div className="relative mx-auto max-w-[1200px] px-6 pb-16 pt-14 min-[1100px]:px-10 min-[1100px]:pt-16">
                <HomeHero
                    userName={userName}
                    now={now}
                    eventSummary={eventSummary}
                    taskSummary={taskSummary}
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
