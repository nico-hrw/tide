"use client";

import React from "react";
import { DT } from "@/lib/designTokens";

export type BriefingTagTone = "neutral" | "todo" | "event" | "warn" | "accent";

export function BriefingTag({ label, tone = "neutral" }: { label: string; tone?: BriefingTagTone }) {
    const isTodo = tone === "todo" || tone === "accent";
    return (
        <span
            className="ml-2 inline-block align-[1px] text-[11px] font-semibold tracking-[0.01em]"
            style={{
                borderRadius: DT.briefing.tagRadius,
                padding: "2px 7px",
                backgroundColor: isTodo ? DT.briefing.todoBg : DT.briefing.tagBg,
                color: isTodo ? DT.briefing.todoInk : DT.briefing.tagInk,
            }}
        >
            {label}
        </span>
    );
}

function parseBriefingTagTone(raw: string): BriefingTagTone {
    switch (raw) {
        case "neutral":
        case "todo":
        case "event":
        case "warn":
        case "accent":
            return raw;
        default:
            return "neutral";
    }
}

const KIND_DOT: Record<string, string> = {
    event: "#2563eb",
    todo: "#059669",
    note: "#6366f1",
    warn: "#d97706",
    text: "#8c8c94",
};

function InlinePill({
    kind,
    label,
    tooltip,
    onClick,
}: {
    kind: string;
    label: string;
    tooltip?: string;
    onClick?: () => void;
}) {
    const dotColor = KIND_DOT[kind] || KIND_DOT.text;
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
export function renderBriefingProse(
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

            if (kind === "tag") {
                const tagColonIdx = refOrLabel.indexOf(":");
                if (tagColonIdx >= 0) {
                    const tone = parseBriefingTagTone(refOrLabel.slice(0, tagColonIdx).trim());
                    const tagLabel = refOrLabel.slice(tagColonIdx + 1).trim();
                    return <BriefingTag key={idx} label={tagLabel} tone={tone} />;
                }
                return <BriefingTag key={idx} label={refOrLabel} tone="neutral" />;
            }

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
