"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Sparkles, Check, X, GitCompare } from "lucide-react";
import { useAIStore } from "@/store/useAIStore";
import { diffWords, getPlainTextFromJSON } from "@/lib/diff";
import NoteVersionDiffView from "./NoteVersionDiffView";
import type { NoteBackupPoint } from "@/hooks/useNoteBackups";

interface NoteProposalBannerProps {
    noteId: string;
    currentContent: Record<string, unknown> | null;
    onAccepted?: () => void;
}

export function NoteProposalBanner({ noteId, currentContent, onAccepted }: NoteProposalBannerProps) {
    const proposals = useAIStore((s) => s.proposals);
    const fetchProposals = useAIStore((s) => s.fetchProposals);
    const acceptProposal = useAIStore((s) => s.acceptProposal);
    const rejectProposal = useAIStore((s) => s.rejectProposal);

    const [showDiff, setShowDiff] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (proposals.length === 0) {
            void fetchProposals();
        }
    }, [noteId, proposals.length, fetchProposals]);

    const proposal = useMemo(
        () => proposals.find((p) => p.resource_type === "note" && p.target_id === noteId && p.status === "pending") ?? null,
        [proposals, noteId],
    );

    const proposedContentRaw = typeof proposal?.payload?.content === "string" ? proposal.payload.content : "";
    const currentPlainText = useMemo(() => getPlainTextFromJSON(currentContent), [currentContent]);

    const { diffChanges, syntheticPoint, proposedJson } = useMemo(() => {
        let parsedJson: Record<string, unknown> | null = null;
        let proposedPlain = proposedContentRaw;
        if (proposedContentRaw.trim().startsWith("{")) {
            try {
                const candidate = JSON.parse(proposedContentRaw) as Record<string, unknown>;
                if (candidate && candidate.type === "doc") {
                    parsedJson = candidate;
                    proposedPlain = getPlainTextFromJSON(candidate);
                }
            } catch {
                // Plain text / markdown content
            }
        }
        const changes = diffWords(proposedPlain, currentPlainText);
        const ts = proposal?.created_at ?? new Date().toISOString();
        const d = new Date(ts);
        const point: NoteBackupPoint = {
            id: proposal?.id ?? "ai-proposal",
            slotName: "ai-proposal",
            label: "KI-Vorschlag",
            updatedAt: ts,
            formattedDate: d.toLocaleDateString("de-DE"),
            formattedTime: d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }),
            isCurrent: false,
            timestamp: ts,
            authorName: "KI-Agent",
        };
        return { diffChanges: changes, syntheticPoint: point, proposedJson: parsedJson };
    }, [proposedContentRaw, currentPlainText, proposal?.created_at]);

    if (!proposal) return null;

    const handleAccept = async () => {
        if (busy) return;
        setBusy(true);
        setError(null);
        try {
            await acceptProposal(proposal.id);
            setShowDiff(false);
            if (noteId) {
                window.dispatchEvent(new CustomEvent("tide:external_note_updated", { detail: { fileId: noteId } }));
            }
            onAccepted?.();
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setBusy(false);
        }
    };

    const handleReject = async () => {
        if (busy) return;
        setBusy(true);
        setError(null);
        try {
            await rejectProposal(proposal.id);
            setShowDiff(false);
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="mb-3 rounded-[12px] border border-t2-accent/35 bg-t2-accent/10 px-3.5 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-t2-accent" />
                    <span className="text-[13px] font-semibold text-t2-ink">
                        {proposal.action === "delete" ? "KI schlägt Löschen dieser Notiz vor" : "KI-Änderungsvorschlag verfügbar"}
                    </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                    {proposal.action !== "delete" && (
                        <button
                            type="button"
                            onClick={() => setShowDiff((v) => !v)}
                            className="inline-flex items-center gap-1 rounded-md border border-t2-line bg-t2-surface px-2.5 py-1 text-[12px] font-medium text-t2-ink hover:bg-t2-sub"
                        >
                            <GitCompare className="h-3.5 w-3.5" />
                            {showDiff ? "Diff schließen" : "Diff ansehen"}
                        </button>
                    )}
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleAccept()}
                        className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[12px] font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                        <Check className="h-3.5 w-3.5" />
                        Übernehmen
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReject()}
                        className="inline-flex items-center gap-1 rounded-md border border-t2-line bg-t2-surface px-2.5 py-1 text-[12px] text-t2-ink-2 hover:text-rose-600 disabled:opacity-50"
                    >
                        <X className="h-3.5 w-3.5" />
                        Verwerfen
                    </button>
                </div>
            </div>
            {error && <p className="mt-1.5 text-[12px] text-rose-600 dark:text-rose-400">{error}</p>}
            {showDiff && (
                <div className="mt-3 rounded-[10px] border border-t2-line bg-t2-surface p-2">
                    <NoteVersionDiffView
                        point={syntheticPoint}
                        diffChanges={diffChanges}
                        rawPlainText={proposedContentRaw}
                        selectedContent={proposedJson}
                        currentContent={currentContent}
                    />
                </div>
            )}
        </div>
    );
}
