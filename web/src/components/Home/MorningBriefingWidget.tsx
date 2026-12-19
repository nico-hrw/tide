"use client";

import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Sparkles, ChevronDown, ChevronUp, X, Database } from "lucide-react";
import type { AIReport, AIReportItem, AIReportSection, AIReportSource } from "@/store/useAIStore";

interface MorningBriefingWidgetProps {
    report: AIReport | null;
    onDismiss: (id: string) => Promise<void>;
    onOpenNote?: (noteId: string) => void;
    onOpenView?: (view: "calendar" | "todos") => void;
}

const KIND_DOT: Record<string, string> = {
    event: "#2563eb",
    todo: "#059669",
    note: "#6366f1",
    warn: "#d97706",
    text: "#8c8c94",
};

function normalizeItem(raw: string | AIReportItem): AIReportItem {
    return typeof raw === "string" ? { label: raw, kind: "text" } : raw;
}

function InlinePill({
    kind,
    label,
    tooltip,
    color,
    onClick,
}: {
    kind: string;
    label: string;
    tooltip?: string;
    color?: string;
    onClick?: () => void;
}) {
    const dotColor = color || KIND_DOT[kind] || KIND_DOT.text;
    return (
        <span className="group/tip relative inline-flex align-baseline">
            <button
                type="button"
                onClick={onClick}
                className="mx-0.5 inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] bg-t2-sub px-[7px] py-[1px] text-[13px] font-medium text-t2-ink transition-colors hover:bg-t2-line"
            >
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: dotColor }} />
                <span>{label}</span>
            </button>
            {tooltip && (
                <span className="pointer-events-none invisible absolute bottom-[calc(100%+8px)] left-1/2 z-40 w-max max-w-[280px] -translate-x-1/2 translate-y-1 rounded-[10px] bg-zinc-900 px-3 py-2 text-[12px] font-normal leading-snug text-zinc-50 opacity-0 shadow-xl transition-all duration-150 group-hover/tip:visible group-hover/tip:translate-y-0 group-hover/tip:opacity-100 dark:bg-zinc-800">
                    {tooltip}
                </span>
            )}
        </span>
    );
}

/** Parses ==yellow==, ++green++, --rose--, **bold**, and [[kind:...|label|tooltip]] inline tokens. */
function renderRichProse(
    text: string,
    onOpenNote?: (id: string) => void,
    onOpenView?: (view: "calendar" | "todos") => void,
): React.ReactNode[] {
    const tokenRe = /(\[\[[^\]]+\]\]|==[^=]+==|\+\+[^+]+\+\+|--[^-]+--|\*\*[^*]+\*\*)/g;
    const parts = text.split(tokenRe);
    return parts.map((part, idx) => {
        if (part.startsWith("[[") && part.endsWith("]]")) {
            const inner = part.slice(2, -2).split("|");
            const head = inner[0] ?? "";
            const colonIdx = head.indexOf(":");
            const kind = colonIdx >= 0 ? head.slice(0, colonIdx).trim() : "text";
            const refOrLabel = colonIdx >= 0 ? head.slice(colonIdx + 1).trim() : head.trim();

            let label = refOrLabel;
            let tooltip: string | undefined;
            let noteId: string | undefined;

            if (kind === "note" && inner.length >= 2 && /^[0-9a-f-]{16,}$/i.test(refOrLabel)) {
                noteId = refOrLabel;
                label = inner[1];
                tooltip = inner[2];
            } else {
                tooltip = inner[1];
            }

            const handleClick = () => {
                if (kind === "note" && noteId) onOpenNote?.(noteId);
                else if (kind === "event") onOpenView?.("calendar");
                else if (kind === "todo" || kind === "warn") onOpenView?.("todos");
            };

            return <InlinePill key={idx} kind={kind} label={label} tooltip={tooltip} onClick={handleClick} />;
        }
        if (part.startsWith("==") && part.endsWith("==")) {
            return (
                <mark key={idx} className="rounded-[5px] bg-yellow-400/25 px-1.5 py-0.5 text-t2-ink">
                    {part.slice(2, -2)}
                </mark>
            );
        }
        if (part.startsWith("++") && part.endsWith("++")) {
            return (
                <mark key={idx} className="rounded-[5px] bg-emerald-500/15 px-1.5 py-0.5 text-t2-ink">
                    {part.slice(2, -2)}
                </mark>
            );
        }
        if (part.startsWith("--") && part.endsWith("--")) {
            return (
                <mark key={idx} className="rounded-[5px] bg-rose-500/15 px-1.5 py-0.5 text-t2-ink">
                    {part.slice(2, -2)}
                </mark>
            );
        }
        if (part.startsWith("**") && part.endsWith("**")) {
            return (
                <strong key={idx} className="font-semibold text-t2-ink">
                    {part.slice(2, -2)}
                </strong>
            );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
}

function SectionRenderer({
    sec,
    onOpenNote,
    onOpenView,
}: {
    sec: AIReportSection;
    onOpenNote?: (id: string) => void;
    onOpenView?: (view: "calendar" | "todos") => void;
}) {
    const items = Array.isArray(sec.items) ? sec.items.map(normalizeItem) : [];
    const layout = sec.layout ?? (items[0]?.kind === "event" ? "blobs" : "list");

    const openItem = (item: AIReportItem) => {
        if (item.kind === "note" && item.id) onOpenNote?.(item.id);
        else if (item.kind === "event") onOpenView?.("calendar");
        else if (item.kind === "todo" || item.kind === "warn") onOpenView?.("todos");
    };

    if (layout === "blobs") {
        return (
            <div>
                <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-t2-ink-3">{sec.title}</div>
                <div className="flex flex-wrap gap-2.5">
                    {items.map((item, i) => (
                        <div key={`${item.label}-${i}`} className="group/tip relative inline-flex">
                            <button
                                type="button"
                                onClick={() => openItem(item)}
                                className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-t2-sub px-3.5 py-2 text-[13px] transition-colors hover:bg-t2-line"
                            >
                                <span
                                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                                    style={{ backgroundColor: item.color || KIND_DOT[item.kind ?? "event"] }}
                                />
                                {item.time && <span className="text-[12px] text-t2-ink-3">{item.time}</span>}
                                <span className="font-medium text-t2-ink">{item.label}</span>
                            </button>
                            {(item.tooltip || item.meta) && (
                                <span className="pointer-events-none invisible absolute bottom-[calc(100%+8px)] left-1/2 z-40 w-max max-w-[260px] -translate-x-1/2 translate-y-1 rounded-[10px] bg-zinc-900 px-3 py-2 text-[12px] text-zinc-50 opacity-0 shadow-xl transition-all duration-150 group-hover/tip:visible group-hover/tip:translate-y-0 group-hover/tip:opacity-100 dark:bg-zinc-800">
                                    {item.tooltip || item.meta}
                                </span>
                            )}
                        </div>
                    ))}
                </div>
            </div>
        );
    }

    if (layout === "reviews") {
        return (
            <div>
                <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-t2-ink-3">{sec.title}</div>
                <div className="flex flex-wrap gap-2.5">
                    {items.map((item, i) => (
                        <InlinePill
                            key={`${item.label}-${i}`}
                            kind={item.kind ?? "note"}
                            label={item.label}
                            tooltip={item.tooltip || item.meta}
                            color={item.color}
                            onClick={() => openItem(item)}
                        />
                    ))}
                </div>
            </div>
        );
    }

    return (
        <div>
            <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-t2-ink-3">{sec.title}</div>
            {sec.content && (
                <p className="mb-2.5 text-[13.5px] leading-[1.65] text-t2-ink-2">
                    {renderRichProse(sec.content, onOpenNote, onOpenView)}
                </p>
            )}
            <div className="flex flex-col gap-2.5">
                {items.map((item, i) => (
                    <div key={`${item.label}-${i}`} className="flex items-baseline justify-between gap-3">
                        {item.kind && item.kind !== "text" ? (
                            <InlinePill
                                kind={item.kind}
                                label={item.label}
                                tooltip={item.tooltip}
                                color={item.color}
                                onClick={() => openItem(item)}
                            />
                        ) : (
                            <span className="text-[13.5px] text-t2-ink-2">{item.label}</span>
                        )}
                        {item.meta && <span className="shrink-0 text-[12px] text-t2-ink-3">{item.meta}</span>}
                    </div>
                ))}
            </div>
        </div>
    );
}

export function MorningBriefingWidget({ report, onDismiss, onOpenNote, onOpenView }: MorningBriefingWidgetProps) {
    const [expanded, setExpanded] = useState(true);
    const [sourcesOpen, setSourcesOpen] = useState(false);
    const [busy, setBusy] = useState(false);

    if (!report) return null;

    const sources: AIReportSource[] = Array.isArray(report.metadata?.sources) ? report.metadata.sources : [];
    const paragraphs: string[] = Array.isArray(report.metadata?.paragraphs)
        ? report.metadata.paragraphs
        : report.summary
          ? [report.summary]
          : [];
    const subtitle = typeof report.metadata?.subtitle === "string" ? report.metadata.subtitle : report.report_date;

    const handleDismiss = async (e: React.MouseEvent) => {
        e.stopPropagation();
        if (busy) return;
        setBusy(true);
        try {
            await onDismiss(report.id);
        } finally {
            setBusy(false);
        }
    };

    const sections = Array.isArray(report.sections) ? report.sections : [];
    const triageSections = sections.filter((s) => s.layout === "triage");
    const otherSections = sections.filter((s) => s.layout !== "triage");

    return (
        <section
            aria-label="Morgen-Bericht"
            className="mb-7 rounded-[18px] border border-t2-line bg-t2-surface shadow-[0px_2px_12px_0px_rgba(17,24,39,0.04)]"
        >
            <div
                role="button"
                tabIndex={0}
                onClick={() => setExpanded((v) => !v)}
                onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setExpanded((v) => !v);
                    }
                }}
                aria-expanded={expanded}
                className="flex cursor-pointer select-none items-center justify-between gap-4 rounded-[18px] px-7 py-5 transition-colors hover:bg-t2-sub/40"
            >
                <div className="flex min-w-0 items-center gap-3.5">
                    <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[10px] bg-t2-accent/10 text-t2-accent">
                        <Sparkles className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                        <h3 className="truncate text-[15.5px] font-semibold tracking-[-0.015em] text-t2-ink">{report.title}</h3>
                        <p className="mt-0.5 truncate text-[12.5px] text-t2-ink-3">{subtitle}</p>
                    </div>
                </div>
                <div className="flex shrink-0 items-center gap-2 text-t2-ink-3">
                    <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${expanded ? "rotate-180" : ""}`} />
                    <button
                        type="button"
                        disabled={busy}
                        onClick={handleDismiss}
                        className="flex h-7 w-7 items-center justify-center rounded-lg text-t2-ink-3 transition-colors hover:bg-t2-sub hover:text-t2-ink disabled:opacity-50"
                        aria-label="Bericht verwerfen"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>
            </div>

            <AnimatePresence initial={false}>
                {expanded && (
                    <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.25, ease: "easeInOut" }}
                        className="overflow-hidden"
                    >
                        <div className="px-7 pb-6 pt-2">
                            {paragraphs.length > 0 && (
                                <div className="space-y-4 text-[14.5px] leading-[1.75] text-t2-ink-2">
                                    {paragraphs.map((p, i) => (
                                        <p key={i}>{renderRichProse(p, onOpenNote, onOpenView)}</p>
                                    ))}
                                </div>
                            )}

                            {otherSections.map((sec, idx) => (
                                <div key={`o-${sec.title}-${idx}`} className="mt-6 border-t border-t2-line-soft pt-5">
                                    <SectionRenderer sec={sec} onOpenNote={onOpenNote} onOpenView={onOpenView} />
                                </div>
                            ))}

                            {triageSections.length > 0 && (
                                <div className="mt-6 grid grid-cols-1 gap-7 border-t border-t2-line-soft pt-5 min-[680px]:grid-cols-2">
                                    {triageSections.map((sec, idx) => (
                                        <SectionRenderer key={`t-${sec.title}-${idx}`} sec={sec} onOpenNote={onOpenNote} onOpenView={onOpenView} />
                                    ))}
                                </div>
                            )}

                            {sources.length > 0 && (
                                <div className="mt-6 border-t border-t2-line-soft pt-4">
                                    <button
                                        type="button"
                                        onClick={() => setSourcesOpen((v) => !v)}
                                        className="flex w-full cursor-pointer items-center justify-between py-1 text-[12px] font-medium text-t2-ink-3 hover:text-t2-ink"
                                    >
                                        <span className="inline-flex items-center gap-1.5">
                                            <Database className="h-3.5 w-3.5" />
                                            Quellen dieser Analyse ({sources.length})
                                        </span>
                                        {sourcesOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                                    </button>
                                    {sourcesOpen && (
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
                            )}
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </section>
    );
}
