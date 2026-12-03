"use client";

import React from "react";
import { isSafeActivityUrl } from "@/lib/activity/links";
import type { ActivityBodyFormat } from "@/lib/activity/types";

const INLINE = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\))/g;

/** A deliberately small Markdown subset (bold, italic, code, links, "- " lists). Built from React elements, never HTML. */
function renderInline(text: string): React.ReactNode[] {
    return text.split(INLINE).map((part, i) => {
        if (!part) return null;
        if (part.startsWith("**") && part.endsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
        if (part.startsWith("`") && part.endsWith("`")) return <code key={i} className="rounded bg-t2-sub px-1 text-[12px]">{part.slice(1, -1)}</code>;
        if (part.startsWith("*") && part.endsWith("*") && part.length > 2) return <em key={i}>{part.slice(1, -1)}</em>;
        const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
        if (link) {
            return isSafeActivityUrl(link[2]) ? (
                <a key={i} href={link[2]} target="_blank" rel="noopener noreferrer" className="text-t2-blue underline-offset-2 hover:underline">{link[1]}</a>
            ) : (
                <span key={i}>{link[1]}</span>
            );
        }
        return <React.Fragment key={i}>{part}</React.Fragment>;
    });
}

function Block({ text, markdown }: { text: string; markdown: boolean }) {
    const lines = text.split("\n");
    if (markdown && lines.every((l) => /^[-*] /.test(l))) {
        return (
            <ul className="list-disc space-y-0.5 pl-5">
                {lines.map((l, i) => <li key={i}>{renderInline(l.slice(2))}</li>)}
            </ul>
        );
    }
    return (
        <p>
            {lines.map((l, i) => (
                <React.Fragment key={i}>
                    {i > 0 && <br />}
                    {markdown ? renderInline(l) : l}
                </React.Fragment>
            ))}
        </p>
    );
}

export function ActivityBody({ body, format = "text" }: { body: string; format?: ActivityBodyFormat }) {
    const blocks = body.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
    return (
        <div className="space-y-2 text-[13px] leading-[1.55] text-t2-ink-2">
            {blocks.map((b, i) => <Block key={i} text={b} markdown={format === "markdown"} />)}
        </div>
    );
}
