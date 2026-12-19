"use client";

import React from "react";
import { DT } from "@/lib/designTokens";
import { formatEventRange, type EventSummary, type TaskSummary } from "./homeSummary";

/** Hero card: the appointment that is running now (or the next one) and, small at the bottom, what follows. */
export function NextEventWidget({ summary, now, onOpen }: { summary: EventSummary; now: Date; onOpen?: () => void }) {
    const { featured, following, ongoing } = summary;
    return (
        <section
            aria-label="Aktueller Termin"
            className={`flex min-h-[184px] flex-col rounded-[14px] px-6 py-[22px] text-left${onOpen ? " transition-transform duration-150 hover:-translate-y-0.5 active:scale-[0.99]" : ""}`}
            style={{ background: DT.heroGradient, boxShadow: DT.heroShadow, color: DT.heroInk }}
        >
            {featured ? (
                <button type="button" onClick={onOpen} className="cursor-pointer text-left text-inherit">
                    <span className="block text-[12px] font-semibold uppercase tracking-[0.04em] opacity-85">
                        {ongoing ? "Jetzt" : "Nächster Termin"}
                    </span>
                    <span className="mt-2 block text-[26px] font-bold leading-[1.2]">{featured.event.title || "Ohne Titel"}</span>
                    <span className="mt-2 block text-[14px] opacity-95">{formatEventRange(featured, now)}</span>
                </button>
            ) : (
                <button type="button" onClick={onOpen} className="cursor-pointer text-left text-inherit">
                    <span className="block text-[12px] font-semibold uppercase tracking-[0.04em] opacity-85">Termine</span>
                    <span className="mt-2 block text-[26px] font-bold leading-[1.2]">Nichts anstehend</span>
                </button>
            )}
            {following && (
                <div className="mt-auto border-t border-white/30 pt-2 text-[11px] opacity-80">
                    Als nächstes · {formatEventRange(following, now).replace(/ – .*$/, "")} {following.event.title}
                </div>
            )}
        </section>
    );
}

/** "3/5 Aufgaben heute" with a progress bar and, small, how many are overdue. */
export function TasksWidget({
    summary,
    onOpen,
    variant = "card",
    note,
}: {
    summary: TaskSummary;
    onOpen?: () => void;
    variant?: "card" | "editorial";
    note?: string | null;
}) {
    const { done, total, overdue } = summary;
    const pct = total === 0 ? 0 : Math.round((done / total) * 100);
    if (variant === "editorial") {
        return (
            <section aria-label="Aufgaben heute">
                <button
                    type="button"
                    onClick={onOpen}
                    className="cursor-pointer text-left text-[13px] font-medium text-t2-ink-3 hover:text-t2-ink transition-colors"
                >
                    Aufgaben heute
                </button>
                <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                    <span className="text-[56px] font-bold leading-none tracking-[-0.03em] text-t2-ink">{done}</span>
                    <span className="text-[28px] font-medium leading-none text-t2-ink-3">/ {total}</span>
                </div>
                <div
                    className="mt-3.5 h-1 overflow-hidden rounded-[2px] bg-t2-line"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={pct}
                >
                    <div className="h-full transition-all" style={{ width: `${pct}%`, backgroundColor: DT.briefing.accent }} />
                </div>
                <div
                    className={`mt-2.5 text-[14px] font-medium${overdue === 0 ? " text-t2-ink-3" : ""}`}
                    style={{ color: overdue > 0 ? DT.briefing.overdueInk : undefined }}
                >
                    {overdue > 0 ? `${overdue} überfällig` : "Nichts überfällig"}
                </div>
                {note && <p className="mt-3 text-[14px] leading-[1.55] text-t2-ink-2">{note}</p>}
            </section>
        );
    }
    return (
        <section aria-label="Aufgaben heute" className={`flex min-h-[184px] flex-col justify-between rounded-[14px] border border-t2-line bg-t2-surface px-4 py-3.5 shadow-[0px_4px_16px_0px_rgba(17,24,39,0.06)]${onOpen ? " transition-transform duration-150 hover:-translate-y-0.5 active:scale-[0.99]" : ""}`}>
            <header className="flex items-center justify-between">
                <h3 className="text-[13px] font-semibold text-t2-ink">Aufgaben heute</h3>
                <button type="button" onClick={onOpen} className="cursor-pointer text-[12px] font-medium text-t2-blue hover:underline">Alle</button>
            </header>
            <div className="text-[44px] font-bold leading-none tracking-[-0.02em] text-t2-ink" aria-label={`${done} von ${total} erledigt`}>
                {done}/{total}
            </div>
            <div>
                <div className="h-1.5 overflow-hidden rounded-full bg-t2-line-soft" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                    <div className="h-full rounded-full bg-t2-blue transition-all duration-300" style={{ width: `${pct}%` }} />
                </div>
                <div className="mt-2.5 text-[12px] font-semibold" style={{ color: overdue > 0 ? "var(--t2-late)" : "var(--t2-ink-3)" }}>
                    {overdue > 0 ? `${overdue} überfällig` : "Nichts überfällig"}
                </div>
            </div>
        </section>
    );
}
