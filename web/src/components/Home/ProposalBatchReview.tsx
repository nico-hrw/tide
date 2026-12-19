"use client";

import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, X, FileText, Calendar, CheckSquare, ExternalLink } from "lucide-react";
import type { AIProposal, AIProposalBatch, AIResourceType } from "@/store/useAIStore";

interface ProposalBatchReviewProps {
    batches: AIProposalBatch[];
    onAcceptProposal: (id: string) => Promise<void>;
    onRejectProposal: (id: string) => Promise<void>;
    onAcceptBatch: (batchId: string) => Promise<void>;
    onRejectBatch: (batchId: string) => Promise<void>;
    onOpenNote?: (noteId: string) => void;
}

const RESOURCE_LABEL: Record<AIResourceType, string> = {
    note: "Notiz",
    event: "Termin",
    todo: "Aufgabe",
};

const ACTION_LABEL: Record<string, string> = {
    create: "Neu",
    update: "Änderung",
    delete: "Löschen",
};

function ResourceIcon({ type }: { type: AIResourceType }) {
    if (type === "note") return <FileText className="h-3.5 w-3.5 text-t2-accent" />;
    if (type === "event") return <Calendar className="h-3.5 w-3.5 text-t2-blue" />;
    return <CheckSquare className="h-3.5 w-3.5 text-emerald-500" />;
}

export function ProposalBatchReview({
    batches,
    onAcceptProposal,
    onRejectProposal,
    onAcceptBatch,
    onRejectBatch,
    onOpenNote,
}: ProposalBatchReviewProps) {
    const [busyKey, setBusyKey] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    if (batches.length === 0) return null;

    const run = async (key: string, fn: () => Promise<void>) => {
        if (busyKey) return;
        setBusyKey(key);
        setError(null);
        try {
            await fn();
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setBusyKey(null);
        }
    };

    return (
        <section
            id="proposal-batch-review"
            aria-label="Vorgeschlagene KI-Änderungen"
            className="mb-6 rounded-[14px] border border-t2-line bg-t2-surface px-4 py-3.5 shadow-[0px_4px_16px_0px_rgba(17,24,39,0.06)]"
        >
            <header className="mb-3 flex items-center justify-between">
                <h3 className="text-[13.5px] font-semibold text-t2-ink">Vorgeschlagene KI-Änderungen</h3>
                <span className="text-[12px] text-t2-ink-3">
                    {batches.reduce((acc, b) => acc + b.count, 0)} offen
                </span>
            </header>

            {error && (
                <div className="mb-2.5 rounded-lg bg-rose-500/10 px-3 py-2 text-[12.5px] text-rose-600 dark:text-rose-400">
                    {error}
                </div>
            )}

            <div className="space-y-3">
                {batches.map((batch) => {
                    const isPackage = batch.count > 1 && batch.resource_type !== "note";
                    const title = batch.batch_title || `${RESOURCE_LABEL[batch.resource_type]}-Vorschläge`;
                    return (
                        <div key={batch.batch_id} id={`batch-${batch.batch_id}`} className="rounded-[10px] border border-t2-line-soft bg-t2-sub/40 p-3">
                            {isPackage && (
                                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-t2-line-soft pb-2">
                                    <span className="text-[12.5px] font-semibold text-t2-ink">
                                        {title} ({batch.count})
                                    </span>
                                    <div className="flex items-center gap-1.5">
                                        <button
                                            type="button"
                                            disabled={busyKey !== null}
                                            onClick={() => void run(`b-ok-${batch.batch_id}`, () => onAcceptBatch(batch.batch_id))}
                                            className="inline-flex items-center gap-1 rounded-md bg-t2-accent px-2.5 py-1 text-[11.5px] font-medium text-white transition-colors active:scale-95 hover:opacity-90 disabled:opacity-50"
                                        >
                                            <Check className="h-3.5 w-3.5" />
                                            Paket übernehmen
                                        </button>
                                        <button
                                            type="button"
                                            disabled={busyKey !== null}
                                            onClick={() => void run(`b-no-${batch.batch_id}`, () => onRejectBatch(batch.batch_id))}
                                            className="inline-flex items-center gap-1 rounded-md border border-t2-line bg-t2-surface px-2.5 py-1 text-[11.5px] text-t2-ink-2 transition-colors active:scale-95 hover:text-t2-ink disabled:opacity-50"
                                        >
                                            <X className="h-3.5 w-3.5" />
                                            Verwerfen
                                        </button>
                                    </div>
                                </div>
                            )}

                            <ul className="space-y-1.5">
                                <AnimatePresence mode="popLayout">
                                    {batch.items.map((item: AIProposal) => (
                                        <motion.li
                                            key={item.id}
                                            layout
                                            exit={{ opacity: 0, x: 16, height: 0 }}
                                            transition={{ duration: 0.2 }}
                                            className="flex flex-wrap items-center justify-between gap-2 overflow-hidden rounded-lg bg-t2-surface px-2.5 py-2 ring-1 ring-t2-line-soft"
                                        >
                                            <div className="flex min-w-0 items-center gap-2">
                                                <ResourceIcon type={item.resource_type} />
                                                <span className="rounded bg-t2-sub px-1.5 py-0.5 text-[10.5px] font-medium text-t2-ink-3">
                                                    {ACTION_LABEL[item.action] ?? item.action}
                                                </span>
                                                <span className="truncate text-[13px] font-medium text-t2-ink">
                                                    {item.title || RESOURCE_LABEL[item.resource_type]}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-1.5">
                                                {item.resource_type === "note" && item.target_id && onOpenNote && (
                                                    <button
                                                        type="button"
                                                        onClick={() => onOpenNote(item.target_id!)}
                                                        className="inline-flex items-center gap-1 rounded-md border border-t2-line px-2 py-1 text-[11.5px] text-t2-ink-2 hover:text-t2-ink"
                                                    >
                                                        <ExternalLink className="h-3 w-3" />
                                                        Prüfen
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    disabled={busyKey !== null}
                                                    onClick={() => void run(`ok-${item.id}`, () => onAcceptProposal(item.id))}
                                                    className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-[11.5px] font-medium text-white transition-colors active:scale-95 hover:bg-emerald-500 disabled:opacity-50"
                                                    title="Übernehmen"
                                                >
                                                    <Check className="h-3.5 w-3.5" />
                                                    {!isPackage && "Übernehmen"}
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={busyKey !== null}
                                                    onClick={() => void run(`no-${item.id}`, () => onRejectProposal(item.id))}
                                                    className="inline-flex items-center gap-1 rounded-md border border-t2-line px-2 py-1 text-[11.5px] text-t2-ink-2 transition-colors active:scale-95 hover:text-rose-600 disabled:opacity-50"
                                                    title="Verwerfen"
                                                >
                                                    <X className="h-3.5 w-3.5" />
                                                    {!isPackage && "Verwerfen"}
                                                </button>
                                            </div>
                                        </motion.li>
                                    ))}
                                </AnimatePresence>
                            </ul>
                        </div>
                    );
                })}
            </div>
        </section>
    );
}
