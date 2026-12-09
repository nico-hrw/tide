"use client";

import React, { useState } from "react";
import { Sparkles, ChevronDown, ChevronUp, X } from "lucide-react";
import type { AIReport } from "@/store/useAIStore";

interface MorningBriefingWidgetProps {
    report: AIReport | null;
    onDismiss: (id: string) => Promise<void>;
}

const SEVERITY_DOT: Record<string, string> = {
    alert: "bg-rose-500",
    warn: "bg-amber-500",
    info: "bg-t2-blue",
};

export function MorningBriefingWidget({ report, onDismiss }: MorningBriefingWidgetProps) {
    const [expanded, setExpanded] = useState(true);
    const [busy, setBusy] = useState(false);

    if (!report) return null;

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
            className="mb-5 rounded-[14px] border border-t2-line bg-t2-surface px-4 py-3.5 shadow-[0px_4px_16px_0px_rgba(17,24,39,0.06)]"
        >
            <header className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-t2-accent/15 text-t2-accent">
                        <Sparkles className="h-4 w-4" />
                    </span>
                    <div>
                        <h3 className="text-[14px] font-semibold text-t2-ink">{report.title}</h3>
                        <span className="text-[11.5px] text-t2-ink-3">{report.report_date}</span>
                    </div>
                </div>
                <div className="flex items-center gap-1">
                    <button
                        type="button"
                        onClick={() => setExpanded((v) => !v)}
                        className="rounded-md p-1 text-t2-ink-3 hover:bg-t2-sub hover:text-t2-ink"
                        aria-label={expanded ? "Bericht einklappen" : "Bericht ausklappen"}
                    >
                        {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDismiss()}
                        className="rounded-md p-1 text-t2-ink-3 hover:bg-t2-sub hover:text-t2-ink disabled:opacity-50"
                        aria-label="Bericht verwerfen"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>
            </header>

            {report.summary && (
                <p className="mt-2.5 text-[13.5px] leading-[1.5] text-t2-ink-2">{report.summary}</p>
            )}

            {expanded && Array.isArray(report.sections) && report.sections.length > 0 && (
                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {report.sections.map((sec, idx) => (
                        <div key={`${sec.title}-${idx}`} className="rounded-[10px] border border-t2-line-soft bg-t2-sub/45 px-3 py-2.5">
                            <div className="flex items-center gap-2">
                                <span className={`h-2 w-2 rounded-full ${SEVERITY_DOT[sec.severity ?? "info"] ?? SEVERITY_DOT.info}`} />
                                <h4 className="text-[12.5px] font-semibold text-t2-ink">{sec.title}</h4>
                            </div>
                            {sec.content && <p className="mt-1 text-[12.5px] text-t2-ink-2">{sec.content}</p>}
                            {Array.isArray(sec.items) && sec.items.length > 0 && (
                                <ul className="mt-1.5 space-y-1 text-[12.5px] text-t2-ink-2">
                                    {sec.items.map((item, i) => (
                                        <li key={i} className="flex items-start gap-1.5">
                                            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-t2-ink-3" />
                                            <span>{item}</span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </section>
    );
}
