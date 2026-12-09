import React, { useCallback, useEffect, useState } from "react";
import { Sparkles, Check } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { SettingsCard, SettingsSection } from "../ui/SettingsLayout";
import { Button, Notice } from "../ui/Controls";

export interface AIBriefingConfig {
    profile_context: string;
    briefing_instructions: string;
    include_mail_summary: boolean;
}

const DEFAULT_CONFIG: AIBriefingConfig = {
    profile_context:
        "Student (u. a. InfoRecht, KLR, Software Engineering) + eigenes Projekt (Tide). Morgens eher ruhig, Nachmittage oft flexibel. Fokus auf Abgaben, Klausurvorbereitung und realistische Tagesplanung.",
    briefing_instructions:
        "Schreibe kurz, ruhig und auf den Punkt — keine langen Fließtext-Absätze oder Floskeln (maximal 1–2 kurze Sätze pro Block, wie ein knapper Editorial-Überblick). Nutze strukturierte Blöcke mit Zeit-Labels (z. B. 'Morgen früh, 07:30') und kurzen Tags (Termin, Todo, Frist). Ordne Termine und Todos im Zusammenhang ein und betone nur das wirklich Wichtige.",
    include_mail_summary: false,
};

export function AIBriefingSettingsSection() {
    const [config, setConfig] = useState<AIBriefingConfig>(DEFAULT_CONFIG);
    const [loaded, setLoaded] = useState(false);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(async () => {
        try {
            const res = await apiFetch("/api/v1/user/settings");
            if (!res.ok) return;
            const data: { settings?: { ai_briefing?: Partial<AIBriefingConfig> } } = await res.json();
            const remote = data.settings?.ai_briefing;
            if (remote) {
                setConfig({
                    profile_context: remote.profile_context ?? DEFAULT_CONFIG.profile_context,
                    briefing_instructions: remote.briefing_instructions ?? DEFAULT_CONFIG.briefing_instructions,
                    include_mail_summary: Boolean(remote.include_mail_summary),
                });
            }
        } catch {
            // keep default template
        } finally {
            setLoaded(true);
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load]);

    const save = async () => {
        if (saving) return;
        setSaving(true);
        setSaved(false);
        setError(null);
        try {
            const res = await apiFetch("/api/v1/user/settings", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ai_briefing: config }),
            });
            if (!res.ok) throw new Error((await res.text()) || `HTTP ${res.status}`);
            setSaved(true);
            setTimeout(() => setSaved(false), 2500);
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setSaving(false);
        }
    };

    return (
        <SettingsSection
            title="Morning Briefing · Vorgaben & Steckbrief"
            hint="Diese Vorgaben liest der KI-Agent zuerst über die Settings-API aus, um Fokus, Stil und Kontext an deine aktuelle Lage anzupassen."
        >
            {error && (
                <div className="mb-3">
                    <Notice tone="error">{error}</Notice>
                </div>
            )}
            <SettingsCard>
                <div className="space-y-4 p-4">
                    <div>
                        <label className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-t2-ink">
                            <Sparkles className="h-3.5 w-3.5 text-t2-accent" />
                            Steckbrief &amp; aktuelle Umstände
                        </label>
                        <textarea
                            rows={3}
                            disabled={!loaded}
                            value={config.profile_context}
                            onChange={(e) => setConfig((c) => ({ ...c, profile_context: e.target.value }))}
                            className="w-full rounded-ui border border-t2-line bg-t2-sub/40 px-3 py-2 text-[13px] leading-relaxed text-t2-ink outline-none focus:border-t2-accent"
                            placeholder="Kurzer Steckbrief, aktuelle Prüfungen, Projekte, Arbeitszeiten…"
                        />
                    </div>

                    <div>
                        <label className="mb-1.5 block text-[13px] font-medium text-t2-ink">
                            Briefing-Vorgaben &amp; gewünschter Fokus
                        </label>
                        <textarea
                            rows={3}
                            disabled={!loaded}
                            value={config.briefing_instructions}
                            onChange={(e) => setConfig((c) => ({ ...c, briefing_instructions: e.target.value }))}
                            className="w-full rounded-ui border border-t2-line bg-t2-sub/40 px-3 py-2 text-[13px] leading-relaxed text-t2-ink outline-none focus:border-t2-accent"
                            placeholder="Wie soll das Briefing aufgebaut sein? Worauf soll geachtet werden?"
                        />
                    </div>

                    <div className="flex items-center justify-between gap-4 border-t border-t2-line-soft pt-3">
                        <div>
                            <div className="text-[13px] font-medium text-t2-ink">Neueste Mails in Analyse einbeziehen</div>
                            <div className="text-[12px] text-t2-ink-3">
                                Erlaubt dem Agenten, aktuelle E-Mails auszuwerten (erfordert zusätzlich den Scope <code className="font-mono">mail:read</code> am Token).
                            </div>
                        </div>
                        <input
                            type="checkbox"
                            checked={config.include_mail_summary}
                            onChange={(e) => setConfig((c) => ({ ...c, include_mail_summary: e.target.checked }))}
                            aria-label="Neueste Mails einbeziehen"
                            className="h-4 w-4 shrink-0 cursor-pointer accent-t2-accent"
                        />
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                        {saved && (
                            <span className="inline-flex items-center gap-1 text-[12px] text-emerald-600 dark:text-emerald-400">
                                <Check className="h-3.5 w-3.5" />
                                Gespeichert
                            </span>
                        )}
                        <Button variant="primary" disabled={saving || !loaded} onClick={() => void save()}>
                            {saving ? "Speichere…" : "Vorgaben speichern"}
                        </Button>
                    </div>
                </div>
            </SettingsCard>
        </SettingsSection>
    );
}
