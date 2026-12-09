"use client";

import React, { useState } from "react";
import { Sparkles, ChevronDown, ChevronUp, X, Calendar, CheckSquare, FileText, Database } from "lucide-react";
import type { AIReport, AIReportItem, AIReportSource } from "@/store/useAIStore";

interface MorningBriefingWidgetProps {
    report: AIReport | null;
    onDismiss: (id: string) => Promise<void>;
    onOpenNote?: (noteId: string) => void;
    onOpenView?: (view: "calendar" | "todos") => void;
}

const SEVERITY_STYLES: Record<string, { dot: string; badge: string }> = {
    alert: { dot: "bg-rose-500", badge: "bg-rose-500/10 text-rose-600 dark:text-rose-400" },
    warn: { dot: "bg-amber-500", badge: "bg-amber-500/10 text-amber-700 dark:text-amber-400" },
    info: { dot: "bg-t2-blue", badge: "bg-t2-blue/10 text-t2-blue" },
};

function normalizeItem(raw: string | AIReportItem): AIReportItem {
    return typeof raw === "string" ? { label: raw, kind: "text" } : raw;
}

function ReportItemRow({
    item,
    onOpenNote,
    onOpenView,
}: {
    item: AIReportItem;
    onOpenNote?: (id: string) => void;
    onOpenView?: (view: "calendar" | "todos") => void;
}) {
    if (item.kind === "event") {
        const accent = item.color || "#3b82f6";
        return (
            <button
                type="button"
                onClick={() => onOpenView?.("calendar")}
                className="group flex w-full items-center gap-2.5 rounded-[10px] border border-t2-line-soft bg-t2-surface px-2.5 py-2 text-left transition-colors hover:border-t2-line hover:bg-t2-sub/40"
            >
                <span className="h-5 w-1 shrink-0 rounded-full" style={{ backgroundColor: accent }} />
                <Calendar className="h-3.5 w-3.5 shrink-0 text-t2-ink-3" />
                {item.time && (
                    <span className="shrink-0 rounded-md bg-t2-sub px-1.5 py-0.5 font-mono text-[11px] font-medium text-t2-ink-2">
                        {item.time}
                    </span>
                )}
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-t2-ink group-hover:text-t2-accent">
                    {item.label}
                </span>
                {item.meta && <span className="shrink-0 text-[11.5px] text-t2-ink-3">{item.meta}</span>}
            </button>
        );
    }

    if (item.kind === "todo" || item.kind === "note") {
        const isNote = item.kind === "note";
        const Icon = isNote ? FileText : CheckSquare;
        const handleClick = () => {
            if (isNote && item.id) onOpenNote?.(item.id);
            else if (!isNote) onOpenView?.("todos");
        };
        return (
            <div className="flex flex-wrap items-center justify-between gap-2 py-0.5">
                <button
                    type="button"
                    onClick={handleClick}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-t2-accent/10 px-2 py-0.5 text-left text-[12.5px] font-medium text-t2-accent ring-1 ring-t2-accent/25 transition-colors hover:bg-t2-accent/20"
                >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                </button>
                {item.meta && <span className="text-[11.5px] text-t2-ink-3">{item.meta}</span>}
            </div>
        );
    }

    return (
        <div className="flex items-start gap-2 py-0.5 text-[12.5px] leading-[1.45] text-t2-ink-2">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-t2-ink-3/60" />
            <span>{item.label}</span>
        </div>
    );
}

export function MorningBriefingWidget({ report, onDismiss, onOpenNote, onOpenView }: MorningBriefingWidgetProps) {
    const [expanded, setExpanded] = useState(true);
    const [sourcesOpen, setSourcesOpen] = useState(false);
    const [busy, setBusy] = useState(false);

    if (!report) return null;

    const sources: AIReportSource[] = Array.isArray(report.metadata?.sources) ? report.metadata.sources : [];

    const handleDismiss = async () => {
        if (busy) return;
        setBusy(true);
        try {
            await onDismiss(report.id);
        } finally {
            setBusy(false);
        }
    };

    return (
        <section
            aria-label="Morgen-Bericht"
            className="mb-6 rounded-[14px] border border-t2-line bg-t2-surface px-5 py-4 shadow-[0px_4px_16px_0px_rgba(17,24,39,0.06)]"
        >
            <header className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-t2-accent/15 text-t2-accent">
                        <Sparkles className="h-4 w-4" />
                    </span>
                    <div>
                        <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-t2-ink">{report.title}</h3>
                        <span className="text-[12px] text-t2-ink-3">{report.report_date}</span>
                    </div>
                </div>
                <div className="flex items-center gap-1">
                    <button
                        type="button"
                        onClick={() => setExpanded((v) => !v)}
                        className="rounded-md p-1.5 text-t2-ink-3 hover:bg-t2-sub hover:text-t2-ink"
                        aria-label={expanded ? "Bericht einklappen" : "Bericht ausklappen"}
                    >
                        {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDismiss()}
                        className="rounded-md p-1.5 text-t2-ink-3 hover:bg-t2-sub hover:text-t2-ink disabled:opacity-50"
                        aria-label="Bericht verwerfen"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>
            </header>

            {report.summary && (
                <p className="mt-3 text-[13.5px] leading-[1.55] text-t2-ink-2">{report.summary}</p>
            )}

            {expanded && Array.isArray(report.sections) && report.sections.length > 0 && (
                <div className="mt-4 grid grid-cols-1 gap-3.5 min-[860px]:grid-cols-2">
                    {report.sections.map((sec, idx) => {
                        const style = SEVERITY_STYLES[sec.severity ?? "info"] ?? SEVERITY_STYLES.info;
                        const items = Array.isArray(sec.items) ? sec.items.map(normalizeItem) : [];
                        return (
                            <div
                                key={`${sec.title}-${idx}`}
                                className="flex flex-col gap-2.5 rounded-[12px] border border-t2-line-soft bg-t2-sub/35 p-3.5"
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <span className={`h-2 w-2 rounded-full ${style.dot}`} />
                                        <h4 className="text-[13px] font-semibold text-t2-ink">{sec.title}</h4>
                                    </div>
                                    {items.length > 0 && (
                                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${style.badge}`}>
                                            {items.length}
                                        </span>
                                    )}
                                </div>
                                {sec.content && <p className="text-[12.5px] leading-[1.5] text-t2-ink-2">{sec.content}</p>}
                                {items.length > 0 && (
                                    <div className="space-y-1.5">
                                        {items.map((item, i) => (
                                            <ReportItemRow
                                                key={`${item.label}-${i}`}
                                                item={item}
                                                onOpenNote={onOpenNote}
                                                onOpenView={onOpenView}
                                            />
                                        ))}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            {expanded && sources.length > 0 && (
                <div className="mt-4 border-t border-t2-line-soft pt-3">
                    <button
                        type="button"
                        onClick={() => setSourcesOpen((v) => !v)}
                        className="flex w-full items-center justify-between text-[12px] font-medium text-t2-ink-3 hover:text-t2-ink"
                    >
                        <span className="inline-flex items-center gap-1.5">
                            <Database className="h-3.5 w-3.5" />
                            Quellen dieser Analyse ({sources.length})
                        </span>
                        {sourcesOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    </button>
                    {sourcesOpen && (
                        <ul className="mt-2.5 flex flex-wrap gap-2">
                            {sources.map((src, i) => (
                                <li
                                    key={`${src.label}-${i}`}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-t2-line-soft bg-t2-sub/50 px-2.5 py-1 text-[11.5px] text-t2-ink-2"
                                >
                                    <span className="font-medium text-t2-ink">{src.label}</span>
                                    {src.count !== undefined && <span className="text-t2-ink-3">({src.count})</span>}
                                    {src.detail && <span className="text-t2-ink-3">· {src.detail}</span>}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </section>
    );
}
