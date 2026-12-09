"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useDataStore } from "@/store/useDataStore";
import { followActivityLink, type ActivityNavigationHandlers } from "@/lib/activity/navigate";
import type { ActivityLink } from "@/lib/activity/types";
import { ActivityFeed } from "./ActivityFeed";
import { NextEventWidget, TasksWidget } from "./HomeWidgets";
import { MorningBriefingWidget } from "./MorningBriefingWidget";
import { ProposalBatchReview } from "./ProposalBatchReview";
import { useAIStore } from "@/store/useAIStore";
import { fireConfetti } from "@/components/Layout/MobileHeaderWidgets";
import {
    dailySentence, formatLongDate, homeGreeting, summarizeEvents, summarizeTasks, type HomeEvent,
} from "./homeSummary";

export interface HomePageProps {
    userName?: string;
    events: readonly HomeEvent[];
    navigation: ActivityNavigationHandlers;
}

/** Start page: greeting, current appointment, today's todos and the activity feed. */
export default function HomePage({ userName, events, navigation }: HomePageProps) {
    const { tasks, notes, activeSafes, enabledExtensions } = useDataStore(useShallow((s) => ({ tasks: s.tasks, notes: s.notes, activeSafes: s.activeSafes, enabledExtensions: s.enabledExtensions })));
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

    // The current appointment and "today" change while the page stays open.
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        const id = setInterval(() => setNow(new Date()), 60_000);
        return () => clearInterval(id);
    }, []);

    const eventSummary = useMemo(() => summarizeEvents(events, now), [events, now]);
    const taskSummary = useMemo(() => summarizeTasks(tasks, activeSafes, now), [tasks, activeSafes, now]);
    const follow = (link: ActivityLink) => { followActivityLink(link, navigation); };

    return (
        <div className="h-full overflow-y-auto" data-testid="home-page">
            <div className="mx-auto max-w-[880px] px-6 pb-16 pt-[16vh] min-[1100px]:px-10">
                <header className="mb-5">
                    <h1 className="text-[36px] font-bold leading-[1.15] tracking-[-0.02em] text-t2-ink">
                        {homeGreeting(now)}
                        {userName ? (
                            <>
                                {", "}
                                <span
                                    className="inline-block text-[52px] leading-[1.1] text-t2-accent"
                                    onMouseEnter={(e) => fireConfetti(e.currentTarget)}
                                >
                                    {userName}
                                </span>
                            </>
                        ) : null}
                    </h1>
                    <div className="mt-3.5 text-[20px] font-semibold text-t2-ink">{formatLongDate(now)}</div>
                    <p className="mt-1.5 text-[17px] leading-[1.5] text-t2-ink-3">{dailySentence(eventSummary, taskSummary)}</p>
                </header>

                <div className="mb-7 grid grid-cols-1 gap-3.5 min-[1000px]:grid-cols-[1.3fr_1fr]">
                    <NextEventWidget summary={eventSummary} now={now} onOpen={() => navigation.openView("calendar")} />
                    <TasksWidget summary={taskSummary} onOpen={() => navigation.openView("todos")} />
                </div>

                <MorningBriefingWidget
                    report={latestReport}
                    onDismiss={deleteReport}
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
