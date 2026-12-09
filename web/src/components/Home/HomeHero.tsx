"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronUp, Database, X } from "lucide-react";
import { calendarPalette, DT } from "@/lib/designTokens";
import type {
    AIProposalBatch,
    AIReport,
    AIReportBlock,
    AIReportBubble,
    AIReportItem,
    AIReportSection,
    AIReportSource,
    AIReportSuggestion,
    AIReportTodoItem,
} from "@/store/useAIStore";
import { BriefingTag, renderBriefingProse } from "./BriefingProse";
import { NextEventWidget, TasksWidget } from "./HomeWidgets";
import {
    dailySentence,
    formatLongDate,
    homeGreeting,
    type EventSummary,
    type ImportantTaskItem,
    type TaskSummary,
} from "./homeSummary";
import { fireConfetti } from "@/components/Layout/MobileHeaderWidgets";

const BUBBLE_PALETTE: Record<
    NonNullable<AIReportBubble["tone"]>,
    { background: string; color: string; border?: string }
> = {
    hero:      { background: DT.heroGradient, color: DT.heroInk },
    praktikum: { background: calendarPalette.praktikum.bg, color: calendarPalette.praktikum.ink },
    studium:   { background: calendarPalette.studium.bg,   color: calendarPalette.studium.ink },
    social:    { background: calendarPalette.social.bg,    color: calendarPalette.social.ink },
    uni:       { background: calendarPalette.uni.bg,       color: calendarPalette.uni.ink },
    geb:       { background: calendarPalette.geb.bg,       color: calendarPalette.geb.ink },
    indigo:    { background: calendarPalette.praktikum.bg, color: calendarPalette.praktikum.ink },
    emerald:   { background: calendarPalette.studium.bg,   color: calendarPalette.studium.ink },
    amber:     { background: calendarPalette.social.bg,    color: calendarPalette.social.ink },
    rose:      { background: calendarPalette.uni.bg,       color: calendarPalette.uni.ink },
    neutral:   { background: "var(--t2-surface)",          color: "var(--t2-ink)", border: "1px solid var(--t2-line)" },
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
    const tone = bubble.tone ?? "praktikum";
    const palette = BUBBLE_PALETTE[tone] ?? BUBBLE_PALETTE.praktikum;
    const handleClick = () => {
        if (bubble.kind === "note" && bubble.id) onOpenNote?.(bubble.id);
        else if (bubble.kind === "event") onOpenView?.("calendar");
        else if (bubble.kind === "todo") onOpenView?.("todos");
    };

    return (
        <button
            type="button"
            onClick={handleClick}
            className="flex min-h-[96px] cursor-pointer flex-col justify-between rounded-[14px] px-4 py-3.5 text-left transition-transform duration-150 hover:-translate-y-0.5"
            style={{
                background: palette.background,
                color: palette.color,
                border: palette.border ?? "none",
                boxShadow: tone === "hero" ? DT.heroShadow : undefined,
            }}
        >
            <span className="block text-[11px] font-bold uppercase tracking-[0.06em] opacity-80">
                {bubble.kicker}
            </span>
            <div className="mt-2">
                <div className="text-[16px] font-bold leading-[1.2] tracking-[-0.015em]">{bubble.title}</div>
                {bubble.subtitle && (
                    <div className="mt-1.5 text-[12.5px] leading-snug opacity-85">
                        {bubble.subtitle}
                    </div>
                )}
            </div>
        </button>
    );
}

function SectionItemRow({
    item,
    onOpenNote,
    onOpenView,
}: {
    item: string | AIReportItem;
    onOpenNote: (id: string) => void;
    onOpenView: (view: "calendar" | "todos") => void;
}) {
    if (typeof item === "string") {
        return <li>{renderBriefingProse(item, onOpenNote, onOpenView)}</li>;
    }

    const isClickable =
        (item.kind === "note" && Boolean(item.id)) ||
        item.kind === "event" ||
        item.kind === "todo" ||
        item.kind === "warn";

    const handleClick = () => {
        if (item.kind === "note" && item.id) onOpenNote(item.id);
        else if (item.kind === "event") onOpenView("calendar");
        else if (item.kind === "todo" || item.kind === "warn") onOpenView("todos");
    };

    return (
        <li className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            {item.time && <span className="tabular-nums text-[14px] text-t2-ink-3">{item.time}</span>}
            {isClickable ? (
                <button
                    type="button"
                    title={item.tooltip}
                    onClick={handleClick}
                    className="cursor-pointer text-left text-t2-ink underline decoration-t2-line underline-offset-4 transition-colors hover:text-t2-accent"
                >
                    {renderBriefingProse(item.label, onOpenNote, onOpenView)}
                </button>
            ) : (
                <span title={item.tooltip}>{renderBriefingProse(item.label, onOpenNote, onOpenView)}</span>
            )}
            {item.meta && <span className="text-[14px] text-t2-ink-3">· {item.meta}</span>}
        </li>
    );
}

interface HomeHeroProps {
    userName?: string;
    now: Date;
    eventSummary: EventSummary;
    taskSummary: TaskSummary;
    importantTasks?: ImportantTaskItem[];
    report: AIReport | null;
    batches?: AIProposalBatch[];
    onDismissReport: (id: string) => Promise<void>;
    onOpenNote: (id: string) => void;
    onOpenView: (view: "calendar" | "todos") => void;
}

export function HomeHero({
    userName,
    now,
    eventSummary,
    taskSummary,
    importantTasks = [],
    report,
    batches = [],
    onDismissReport,
    onOpenNote,
    onOpenView,
}: HomeHeroProps) {
    const [sourcesOpen, setSourcesOpen] = useState(false);
    const [dismissing, setDismissing] = useState(false);

    const handleDismiss = async () => {
        if (!report || dismissing) return;
        setDismissing(true);
        try {
            await onDismissReport(report.id);
        } finally {
            setDismissing(false);
        }
    };

    if (!report) {
        return (
            <header className="mb-8 grid grid-cols-1 items-start gap-8 min-[960px]:grid-cols-[1.15fr_1fr]">
                {/* Left: Greeting + Daily Sentence */}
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
                    </div>

                    <p className="mt-4 max-w-[60ch] text-[16.5px] leading-[1.6] text-t2-ink-3">
                        {dailySentence(eventSummary, taskSummary)}
                    </p>
                </div>

                {/* Right: Colored Bubbles (Live Event + Tasks) */}
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <NextEventWidget summary={eventSummary} now={now} onOpen={() => onOpenView("calendar")} />
                    <TasksWidget summary={taskSummary} onOpen={() => onOpenView("todos")} />
                </div>
            </header>
        );
    }

    const tasksNote = typeof report.metadata?.tasks_note === "string" ? report.metadata.tasks_note : null;
    const blocks: AIReportBlock[] = Array.isArray(report.metadata?.blocks) ? report.metadata.blocks : [];
    const paragraphs: string[] = Array.isArray(report.metadata?.paragraphs) ? report.metadata.paragraphs : [];
    const sections: AIReportSection[] = Array.isArray(report.sections) ? report.sections : [];
    const customBubbles: AIReportBubble[] = Array.isArray(report.metadata?.bubbles) ? report.metadata.bubbles : [];
    const customSuggestions: AIReportSuggestion[] = Array.isArray(report.metadata?.suggestions)
        ? report.metadata.suggestions
        : [];
    const sources: AIReportSource[] = Array.isArray(report.metadata?.sources) ? report.metadata.sources : [];
    const hasBodyContent = blocks.length > 0 || paragraphs.length > 0 || sections.length > 0;
    const importantList =
        Array.isArray(report.metadata?.important_todos) && report.metadata.important_todos.length > 0
            ? report.metadata.important_todos.map((item: string | AIReportTodoItem) =>
                  typeof item === "string"
                      ? { title: item, overdue: false }
                      : { id: item.id, title: item.title, due: item.due ?? item.meta, overdue: Boolean(item.overdue) }
              )
            : importantTasks;

    return (
        <header className="mb-8">
            {/* 2-Column Editorial Grid */}
            <div className="grid grid-cols-1 items-start gap-10 min-[960px]:grid-cols-[1fr_340px] min-[960px]:gap-[72px]">
                {/* Left Column: Date, Greeting, Lead & Editorial Briefing Blocks */}
                <div className="flex min-w-0 flex-col gap-7">
                    <div>
                        <div className="text-[15px] text-t2-ink-3">{formatLongDate(now)}</div>
                        <h1 className="mt-2 text-[36px] font-bold leading-[1.1] tracking-[-0.025em] text-t2-ink sm:text-[44px]">
                            {homeGreeting(now)}
                            {userName ? (
                                <>
                                    {", "}
                                    <span
                                        className="inline-block text-t2-accent"
                                        onMouseEnter={(e) => fireConfetti(e.currentTarget)}
                                    >
                                        {userName}
                                    </span>
                                </>
                            ) : null}
                        </h1>
                    </div>

                    {report.summary && (
                        <p className="max-w-[600px] text-[20px] leading-[1.5] text-t2-ink-2">
                            {renderBriefingProse(report.summary, onOpenNote, onOpenView)}
                        </p>
                    )}

                    {hasBodyContent && (
                        <div className="flex flex-col gap-4">
                            {blocks.map((block, i) => {
                                const showDivider = block.divider ?? Boolean(block.label);
                                return (
                                    <div key={`block-${i}`} className={showDivider ? "border-t border-t2-line pt-[18px]" : undefined}>
                                        {block.label && (
                                            <div className="mb-1.5 text-[13px] font-medium text-t2-ink-3">{block.label}</div>
                                        )}
                                        <p className="text-[16px] leading-[1.55] text-t2-ink-2">
                                            {renderBriefingProse(block.text, onOpenNote, onOpenView)}
                                            {block.tags && block.tags.length > 0 && (
                                                <span className="ml-1.5 inline-flex flex-wrap items-center gap-1.5 align-baseline">
                                                    {block.tags.map((t, ti) => (
                                                        <BriefingTag key={ti} label={t.label} tone={t.tone} />
                                                    ))}
                                                </span>
                                            )}
                                        </p>
                                    </div>
                                );
                            })}

                            {paragraphs.map((p, i) => (
                                <p key={`p-${i}`} className="text-[16px] leading-[1.55] text-t2-ink-2">
                                    {renderBriefingProse(p, onOpenNote, onOpenView)}
                                </p>
                            ))}

                            {sections.map((section, i) => (
                                <div key={`sec-${i}`} className="border-t border-t2-line pt-[18px]">
                                    <div className="mb-1.5 text-[13px] font-medium text-t2-ink-3">{section.title}</div>
                                    {section.content && (
                                        <p className="text-[16px] leading-[1.55] text-t2-ink-2">
                                            {renderBriefingProse(section.content, onOpenNote, onOpenView)}
                                        </p>
                                    )}
                                    {section.items && section.items.length > 0 && (
                                        <ul
                                            className={`space-y-1.5 text-[16px] leading-[1.55] text-t2-ink-2 ${section.content ? "mt-1.5" : ""}`}
                                        >
                                            {section.items.map((item, ii) => (
                                                <SectionItemRow
                                                    key={ii}
                                                    item={item}
                                                    onOpenNote={onOpenNote}
                                                    onOpenView={onOpenView}
                                                />
                                            ))}
                                        </ul>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Right Column: Editorial Tasks, Important Todos, Optional Bubbles & KI-Vorschläge */}
                <div className="flex flex-col gap-8">
                    <TasksWidget
                        summary={taskSummary}
                        variant="editorial"
                        note={tasksNote}
                        onOpen={() => onOpenView("todos")}
                    />

                    {importantList.length > 0 && (
                        <div className="border-t border-t2-line pt-5">
                            <div className="mb-3 flex items-center justify-between">
                                <span className="text-[13px] font-medium text-t2-ink-3">Wichtige Todos</span>
                                <button
                                    type="button"
                                    onClick={() => onOpenView("todos")}
                                    className="cursor-pointer text-[12px] font-medium text-t2-ink-3 transition-colors hover:text-t2-ink"
                                >
                                    Alle →
                                </button>
                            </div>
                            <ul className="space-y-2">
                                {importantList.map((todo, i) => (
                                    <li key={todo.id ?? `imp-todo-${i}`}>
                                        <button
                                            type="button"
                                            onClick={() => onOpenView("todos")}
                                            className="group flex w-full cursor-pointer items-baseline justify-between gap-4 text-left text-[14px] leading-snug text-t2-ink transition-colors hover:text-t2-accent"
                                        >
                                            <span className="min-w-0 truncate font-medium group-hover:underline">{todo.title}</span>
                                            {todo.due && (
                                                <span
                                                    className={`shrink-0 text-right text-[12px] tabular-nums ${todo.overdue ? "" : "text-t2-ink-3"}`}
                                                    style={todo.overdue ? { color: DT.briefing.overdueInk } : undefined}
                                                >
                                                    {todo.due}
                                                </span>
                                            )}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {customBubbles.length > 0 && (
                        <div className="grid grid-cols-1 gap-3.5">
                            {customBubbles.slice(0, 2).map((b, i) => (
                                <AIBubbleCard
                                    key={`${b.kicker}-${i}`}
                                    bubble={b}
                                    onOpenNote={onOpenNote}
                                    onOpenView={onOpenView}
                                />
                            ))}
                        </div>
                    )}

                    {(batches.length > 0 || customSuggestions.length > 0) && (
                        <div
                            className="mt-auto border border-t2-line bg-t2-surface px-[22px] py-5"
                            style={{ borderRadius: DT.briefing.cardRadius }}
                        >
                            <div className="text-[14px] font-semibold text-t2-ink">KI-Vorschläge</div>
                            <p className="mt-1 mb-2.5 text-[13px] leading-[1.5] text-t2-ink-3">
                                Noch nicht übernommen. Du entscheidest, was passt.
                            </p>

                            {batches.map((batch) => (
                                <button
                                    key={batch.batch_id}
                                    type="button"
                                    onClick={() =>
                                        document
                                            .getElementById(`batch-${batch.batch_id}`)
                                            ?.scrollIntoView({ behavior: "smooth", block: "center" })
                                    }
                                    className="flex w-full cursor-pointer items-center justify-between border-t border-t2-line py-3 text-left text-[15px] text-t2-ink transition-colors hover:text-t2-accent"
                                >
                                    <span>{batch.batch_title || "Vorschläge"}</span>
                                    <span className="tabular-nums text-t2-ink-3">{batch.count}</span>
                                </button>
                            ))}

                            {customSuggestions.map((s, idx) => {
                                const isClickable =
                                    (s.kind === "note" && Boolean(s.id)) ||
                                    s.kind === "event" ||
                                    s.kind === "todo";
                                const rowBody = (
                                    <>
                                        <span>{s.label}</span>
                                        {s.count !== undefined && (
                                            <span className="tabular-nums text-t2-ink-3">{s.count}</span>
                                        )}
                                    </>
                                );

                                if (!isClickable) {
                                    return (
                                        <div
                                            key={`${s.label}-${idx}`}
                                            className="flex w-full items-center justify-between border-t border-t2-line py-3 text-left text-[15px] text-t2-ink"
                                        >
                                            {rowBody}
                                        </div>
                                    );
                                }

                                const handleSuggestionClick = () => {
                                    if (s.kind === "note" && s.id) onOpenNote(s.id);
                                    else if (s.kind === "event") onOpenView("calendar");
                                    else if (s.kind === "todo") onOpenView("todos");
                                };

                                return (
                                    <button
                                        key={`${s.label}-${idx}`}
                                        type="button"
                                        onClick={handleSuggestionClick}
                                        className="flex w-full cursor-pointer items-center justify-between border-t border-t2-line py-3 text-left text-[15px] text-t2-ink transition-colors hover:text-t2-accent"
                                    >
                                        {rowBody}
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>

            {/* Footer Bar (Fußzeile) */}
            <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-t2-line pt-5 text-[13px] text-t2-ink-3">
                {sources.length > 0 ? (
                    <button
                        type="button"
                        onClick={() => setSourcesOpen((v) => !v)}
                        className="inline-flex cursor-pointer items-center gap-1.5 font-medium transition-colors hover:text-t2-ink"
                    >
                        <Database className="h-3.5 w-3.5" />
                        <span>Quellen dieser Analyse ({sources.length})</span>
                        {sourcesOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    </button>
                ) : (
                    <span />
                )}

                <button
                    type="button"
                    disabled={dismissing}
                    onClick={() => void handleDismiss()}
                    className="inline-flex cursor-pointer items-center gap-1 transition-colors hover:text-t2-ink disabled:opacity-50"
                >
                    <X className="h-3.5 w-3.5" />
                    <span>Briefing ausblenden</span>
                </button>
            </div>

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
        </header>
    );
}
