"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronUp, Database, X } from "lucide-react";
import { DT } from "@/lib/designTokens";
import type { AIReport, AIReportBubble, AIReportSource } from "@/store/useAIStore";
import { renderBriefingProse } from "./BriefingProse";
import { NextEventWidget, TasksWidget } from "./HomeWidgets";
import { dailySentence, formatLongDate, homeGreeting, type EventSummary, type TaskSummary } from "./homeSummary";
import { fireConfetti } from "@/components/Layout/MobileHeaderWidgets";

const TONE_CLASSES: Record<NonNullable<AIReportBubble["tone"]>, string> = {
    hero: "border-0 text-white",
    indigo: "border border-indigo-500/20 bg-indigo-500/10 text-t2-ink",
    amber: "border border-amber-500/25 bg-amber-500/10 text-t2-ink",
    emerald: "border border-emerald-500/25 bg-emerald-500/10 text-t2-ink",
    rose: "border border-rose-500/25 bg-rose-500/10 text-t2-ink",
    neutral: "border border-t2-line bg-t2-surface text-t2-ink",
};

function AIBubbleCard({
    bubble,
    onOpenNote,
    onOpenView,
}: {
    bubble: AIReportBubble;
    onOpenNote?: (id: string) => void;
    onOpenView?: (view: "calendar" | "todos") => void;
}) {
    const tone = bubble.tone ?? "indigo";
    const isHero = tone === "hero";
    const handleClick = () => {
        if (bubble.kind === "note" && bubble.id) onOpenNote?.(bubble.id);
        else if (bubble.kind === "event") onOpenView?.("calendar");
        else if (bubble.kind === "todo") onOpenView?.("todos");
    };

    return (
        <button
            type="button"
            onClick={handleClick}
            className={`flex min-h-[156px] cursor-pointer flex-col justify-between rounded-[18px] px-5 py-4 text-left transition-transform duration-150 hover:-translate-y-0.5 ${TONE_CLASSES[tone]}`}
            style={isHero ? { background: DT.heroGradient, boxShadow: DT.heroShadow, color: DT.heroInk } : undefined}
        >
            <span
                className={`block text-[11px] font-bold uppercase tracking-[0.06em] ${isHero ? "opacity-85" : "text-t2-ink-3"}`}
            >
                {bubble.kicker}
            </span>
            <div className="mt-2">
                <div className="text-[19px] font-bold leading-[1.2] tracking-[-0.015em]">{bubble.title}</div>
                {bubble.subtitle && (
                    <div className={`mt-1.5 text-[12.5px] leading-snug ${isHero ? "opacity-90" : "text-t2-ink-2"}`}>
                        {bubble.subtitle}
                    </div>
                )}
            </div>
        </button>
    );
}

interface HomeHeroProps {
    userName?: string;
    now: Date;
    eventSummary: EventSummary;
    taskSummary: TaskSummary;
    report: AIReport | null;
    onDismissReport: (id: string) => Promise<void>;
    onOpenNote: (id: string) => void;
    onOpenView: (view: "calendar" | "todos") => void;
}

export function HomeHero({
    userName,
    now,
    eventSummary,
    taskSummary,
    report,
    onDismissReport,
    onOpenNote,
    onOpenView,
}: HomeHeroProps) {
    const [sourcesOpen, setSourcesOpen] = useState(false);
    const [dismissing, setDismissing] = useState(false);

    const paragraphs: string[] = report
        ? Array.isArray(report.metadata?.paragraphs) && report.metadata.paragraphs.length > 0
            ? report.metadata.paragraphs
            : report.summary
              ? [report.summary]
              : []
        : [];
    const customBubbles: AIReportBubble[] = report && Array.isArray(report.metadata?.bubbles) ? report.metadata.bubbles : [];
    const sources: AIReportSource[] = report && Array.isArray(report.metadata?.sources) ? report.metadata.sources : [];
    const subtitle = report && typeof report.metadata?.subtitle === "string" ? report.metadata.subtitle : null;

    const handleDismiss = async () => {
        if (!report || dismissing) return;
        setDismissing(true);
        try {
            await onDismissReport(report.id);
        } finally {
            setDismissing(false);
        }
    };

    return (
        <header className="mb-8 grid grid-cols-1 items-start gap-8 min-[960px]:grid-cols-[1.15fr_1fr]">
            {/* Left: Greeting + Seamless Briefing Prose */}
            <div className="min-w-0">
                <h1 className="text-[38px] font-bold leading-[1.12] tracking-[-0.025em] text-t2-ink">
                    {homeGreeting(now)}
                    {userName ? (
                        <>
                            {", "}
                            <span
                                className="inline-block text-[46px] leading-[1.1] text-t2-accent"
                                onMouseEnter={(e) => fireConfetti(e.currentTarget)}
                            >
                                {userName}
                            </span>
                        </>
                    ) : null}
                </h1>

                <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[14px] font-semibold text-t2-ink-3">
                    <span>{formatLongDate(now)}</span>
                    {subtitle && (
                        <>
                            <span>·</span>
                            <span className="font-medium">{subtitle}</span>
                        </>
                    )}
                </div>

                {paragraphs.length > 0 ? (
                    <div className="mt-5 max-w-[64ch] space-y-3.5 text-[15px] leading-[1.75] text-t2-ink-2">
                        {paragraphs.map((p, i) => (
                            <p key={i}>{renderBriefingProse(p, onOpenNote, onOpenView)}</p>
                        ))}
                    </div>
                ) : (
                    <p className="mt-4 max-w-[60ch] text-[16.5px] leading-[1.6] text-t2-ink-3">
                        {dailySentence(eventSummary, taskSummary)}
                    </p>
                )}

                {report && (
                    <div className="mt-4 flex flex-wrap items-center gap-4 text-[12px] text-t2-ink-3">
                        {sources.length > 0 && (
                            <button
                                type="button"
                                onClick={() => setSourcesOpen((v) => !v)}
                                className="inline-flex cursor-pointer items-center gap-1.5 font-medium hover:text-t2-ink"
                            >
                                <Database className="h-3.5 w-3.5" />
                                <span>Quellen ({sources.length})</span>
                                {sourcesOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                            </button>
                        )}
                        <button
                            type="button"
                            disabled={dismissing}
                            onClick={() => void handleDismiss()}
                            className="inline-flex cursor-pointer items-center gap-1 hover:text-t2-ink disabled:opacity-50"
                        >
                            <X className="h-3.5 w-3.5" />
                            <span>Briefing ausblenden</span>
                        </button>
                    </div>
                )}

                {sourcesOpen && sources.length > 0 && (
                    <ul className="mt-3 flex flex-wrap gap-2">
                        {sources.map((src, i) => (
                            <li
                                key={`${src.label}-${i}`}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-t2-sub px-2.5 py-1 text-[12px] text-t2-ink-3"
                            >
                                <span className="font-medium text-t2-ink">{src.label}</span>
                                {src.count !== undefined && <span>({src.count})</span>}
                                {src.detail && <span>· {src.detail}</span>}
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            {/* Right: Colored Bubbles (Live Event + Tasks + optional KI Focus Bubbles) */}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <NextEventWidget summary={eventSummary} now={now} onOpen={() => onOpenView("calendar")} />
                <TasksWidget summary={taskSummary} onOpen={() => onOpenView("todos")} />
                {customBubbles.slice(0, 2).map((b, i) => (
                    <AIBubbleCard key={`${b.kicker}-${i}`} bubble={b} onOpenNote={onOpenNote} onOpenView={onOpenView} />
                ))}
            </div>
        </header>
    );
}
