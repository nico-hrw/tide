"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Calendar, Check, ShieldCheck, AlertCircle, Loader2, ExternalLink } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { getAuthPath } from "@/lib/routeUtils";

const SCOPE_LABELS: Record<string, { title: string; description: string }> = {
    "events:read": {
        title: "Kalendertermine lesen",
        description: "Titel, Zeiten und Details deiner Termine abrufen",
    },
    "events:write": {
        title: "Kalendertermine verwalten",
        description: "Termine erstellen, bearbeiten und löschen",
    },
    "notes:read": {
        title: "Notizen lesen",
        description: "Unverschlüsselte oder freigegebene Notizen lesen",
    },
    "todos:read": {
        title: "Aufgaben lesen",
        description: "Aufgabenlisten und Status abrufen",
    },
    "todos:write": {
        title: "Aufgaben verwalten",
        description: "Aufgaben erstellen und abhaken",
    },
};

function isValidRedirectUri(raw: string): boolean {
    if (!raw) return false;
    try {
        const u = new URL(raw);
        if (u.hash) return false;
        if (u.protocol === "https:") return Boolean(u.hostname);
        if (u.protocol === "http:") {
            const h = u.hostname.toLowerCase();
            return h === "127.0.0.1" || h === "localhost" || h === "[::1]" || h === "::1";
        }
        return false;
    } catch {
        return false;
    }
}

export default function AuthorizePage() {
    const router = useRouter();
    const [checking, setChecking] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [accountLabel, setAccountLabel] = useState<string>("");
    const [params, setParams] = useState<{
        redirectUri: string;
        clientName: string;
        scopes: string[];
        state: string;
        expiresInDays: number;
    }>({
        redirectUri: "",
        clientName: "Externe App",
        scopes: ["events:read"],
        state: "",
        expiresInDays: 0,
    });

    useEffect(() => {
        if (typeof window === "undefined") return;
        const sp = new URLSearchParams(window.location.search);
        const redirectUri = sp.get("redirect_uri")?.trim() || "";
        const clientName = sp.get("client_name")?.trim() || "Externe App";
        const rawScope = sp.get("scope")?.trim() || "events:read";
        const scopes = rawScope
            .split(/[\s,]+/)
            .map((s) => s.trim())
            .filter(Boolean);
        const state = sp.get("state") || "";
        const expiresRaw = Number(sp.get("expires_in_days") || "0");
        const expiresInDays = Number.isFinite(expiresRaw) && expiresRaw >= 0 ? Math.floor(expiresRaw) : 0;

        setParams({
            redirectUri,
            clientName,
            scopes: scopes.length > 0 ? scopes : ["events:read"],
            state,
            expiresInDays,
        });

        let cancelled = false;
        const checkAuth = async () => {
            try {
                const res = await apiFetch("/api/v1/auth/me");
                if (cancelled) return;
                if (!res.ok) {
                    const nextTarget = `/authorize${window.location.search}`;
                    router.replace(`${getAuthPath("/authorize")}?next=${encodeURIComponent(nextTarget)}`);
                    return;
                }
                const data = (await res.json().catch(() => ({}))) as { username?: string; email?: string };
                const storedName = localStorage.getItem("tide_user_name") || localStorage.getItem("tide_user_email") || "";
                setAccountLabel(data.username || data.email || storedName || "Tide-Konto");
                setChecking(false);
            } catch {
                if (!cancelled) {
                    setError("Verbindung zum Tide-Server fehlgeschlagen.");
                    setChecking(false);
                }
            }
        };

        void checkAuth();
        return () => {
            cancelled = true;
        };
    }, [router]);

    const redirectValid = useMemo(() => isValidRedirectUri(params.redirectUri), [params.redirectUri]);
    const redirectHost = useMemo(() => {
        if (!redirectValid) return "";
        try {
            return new URL(params.redirectUri).host;
        } catch {
            return params.redirectUri;
        }
    }, [params.redirectUri, redirectValid]);

    const handleApprove = async () => {
        if (!redirectValid || submitting) return;
        setSubmitting(true);
        setError(null);
        try {
            const res = await apiFetch("/api/v1/oauth/authorize", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    client_name: params.clientName,
                    redirect_uri: params.redirectUri,
                    scopes: params.scopes,
                    expires_in_days: params.expiresInDays,
                }),
            });
            if (!res.ok) {
                const msg = await res.text();
                setError(msg || "Autorisierung fehlgeschlagen.");
                setSubmitting(false);
                return;
            }
            const data = (await res.json()) as { code: string };
            const targetUrl = new URL(params.redirectUri);
            targetUrl.searchParams.set("code", data.code);
            if (params.state) targetUrl.searchParams.set("state", params.state);
            window.location.href = targetUrl.toString();
        } catch {
            setError("Netzwerkfehler bei der Autorisierung.");
            setSubmitting(false);
        }
    };

    const handleDeny = () => {
        if (!redirectValid) {
            router.push("/");
            return;
        }
        const targetUrl = new URL(params.redirectUri);
        targetUrl.searchParams.set("error", "access_denied");
        if (params.state) targetUrl.searchParams.set("state", params.state);
        window.location.href = targetUrl.toString();
    };

    if (checking) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-[var(--background)] text-[var(--foreground)] p-6">
                <div className="flex items-center gap-3 text-sm text-[var(--muted-text)]">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Anmeldung wird geprüft…</span>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen flex items-center justify-center bg-[var(--background)] text-[var(--foreground)] p-4 sm:p-6">
            <div className="w-full max-w-md rounded-2xl border border-[var(--border-color)] bg-[var(--sidebar-bg)] p-6 sm:p-7 shadow-xl">
                <div className="flex items-center gap-3 mb-5">
                    <div className="w-11 h-11 rounded-xl bg-blue-500/15 text-blue-500 flex items-center justify-center shrink-0">
                        <Calendar className="w-6 h-6" />
                    </div>
                    <div className="min-w-0">
                        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-text)]">
                            Tide Web-Login
                        </p>
                        <h1 className="text-lg font-bold leading-snug truncate">
                            {params.clientName} verknüpfen
                        </h1>
                    </div>
                </div>

                <p className="text-sm text-[var(--muted-text)] mb-4">
                    <strong className="text-[var(--foreground)]">{params.clientName}</strong> möchte Zugriff auf dein
                    Tide-Konto (<span className="font-medium text-[var(--foreground)]">{accountLabel}</span>) erhalten.
                </p>

                {!redirectValid && (
                    <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-400 flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>Ungültige oder fehlende redirect_uri. Zugriff kann nicht erteilt werden.</span>
                    </div>
                )}

                {error && (
                    <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-400 flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{error}</span>
                    </div>
                )}

                <div className="rounded-xl border border-[var(--border-color)] bg-[var(--background)]/60 p-3.5 mb-4 space-y-2.5">
                    <div className="text-xs font-semibold text-[var(--muted-text)] uppercase tracking-wide">
                        Angeforderte Berechtigungen
                    </div>
                    {params.scopes.map((scope) => {
                        const info = SCOPE_LABELS[scope];
                        return (
                            <div key={scope} className="flex items-start gap-2.5">
                                <Check className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                                <div className="min-w-0">
                                    <div className="text-sm font-medium">{info ? info.title : scope}</div>
                                    {info && (
                                        <div className="text-xs text-[var(--muted-text)]">{info.description}</div>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>

                {redirectValid && (
                    <div className="flex items-center gap-2 text-xs text-[var(--muted-text)] mb-5 px-1">
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Weiterleitung an: {redirectHost}</span>
                    </div>
                )}

                <div className="flex items-start gap-2 text-xs text-[var(--muted-text)] mb-6 px-1">
                    <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-blue-400" />
                    <span>
                        Du kannst den Zugriff jederzeit in den Tide-Einstellungen unter{" "}
                        <strong className="text-[var(--foreground)]">Zugriff / API-Tokens</strong> widerrufen.
                    </span>
                </div>

                <div className="flex gap-3">
                    <button
                        type="button"
                        onClick={handleDeny}
                        disabled={submitting}
                        className="flex-1 rounded-xl border border-[var(--border-color)] px-4 py-2.5 text-sm font-medium hover:bg-[var(--hover-bg)] transition-colors cursor-pointer disabled:opacity-50"
                    >
                        Ablehnen
                    </button>
                    <button
                        type="button"
                        onClick={handleApprove}
                        disabled={!redirectValid || submitting}
                        className="flex-1 rounded-xl bg-blue-600 hover:bg-blue-500 text-white px-4 py-2.5 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                        {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                        <span>Zugriff erlauben</span>
                    </button>
                </div>
            </div>
        </div>
    );
}
