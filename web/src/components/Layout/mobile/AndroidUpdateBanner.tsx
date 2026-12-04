"use client";

import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, X } from 'lucide-react';
import { getAndroidBridge, isAndroidApp, readAndroidInfo } from '@/lib/androidBridge';

interface LatestVersion {
    versionCode: number;
    versionName: string;
    url: string;
}

const dismissKey = (code: number) => `tide_update_dismissed_${code}`;

/**
 * Inside the Android app: tells the user when a newer app version is published and installs it on request.
 * Dismissing hides the banner for that version only; the next version shows it again.
 */
export function AndroidUpdateBanner() {
    const [latest, setLatest] = useState<LatestVersion | null>(null);
    const [installedCode, setInstalledCode] = useState<number | null>(null);
    const [installedName, setInstalledName] = useState<string>('');
    const [status, setStatus] = useState<string>('');
    const [busy, setBusy] = useState(false);
    const [dismissed, setDismissed] = useState(false);

    useEffect(() => {
        if (!isAndroidApp()) return;
        const info = readAndroidInfo();
        if (!info) return;
        setInstalledCode(info.versionCode);
        setInstalledName(info.version);
        fetch('/android-version.json', { cache: 'no-store' })
            .then((r) => (r.ok ? (r.json() as Promise<LatestVersion>) : null))
            .then((v) => {
                if (!v) return;
                setLatest(v);
                try {
                    setDismissed(localStorage.getItem(dismissKey(v.versionCode)) === '1');
                } catch {
                    // Storage not available: the banner simply shows again next time.
                }
            })
            .catch(() => undefined);

        const onEvent = (e: Event) => {
            const d = (e as CustomEvent<{ type: string; percent?: number; message?: string }>).detail;
            if (d.type === 'updateProgress') setStatus(d.percent != null && d.percent >= 0 ? `Lädt … ${d.percent} %` : 'Lädt …');
            if (d.type === 'updateNeedsPermission') { setStatus('Bitte „Installieren erlauben“ aktivieren und zurückkehren'); setBusy(false); }
            if (d.type === 'updateInstalling') { setStatus('Installation gestartet'); setBusy(false); }
            if (d.type === 'updateError') { setStatus(`Fehlgeschlagen: ${d.message ?? ''}`); setBusy(false); }
        };
        window.addEventListener('tide-android', onEvent);
        return () => window.removeEventListener('tide-android', onEvent);
    }, []);

    if (!latest || installedCode === null || dismissed) return null;
    if (latest.versionCode <= installedCode) return null;

    const dismiss = () => {
        try { localStorage.setItem(dismissKey(latest.versionCode), '1'); } catch { /* ignore */ }
        setDismissed(true);
    };

    return (
        <div
            role="region"
            aria-label="Update für Tide"
            className="flex shrink-0 items-center gap-3 rounded-modal bg-t2-bg p-3 mx-3 mt-2 mb-2 text-t2-ink ring-1 ring-t2-line"
        >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ui bg-t2-accent text-t2-bg" aria-hidden="true">
                <Download className="h-[18px] w-[18px]" />
            </span>
            <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">Update auf {latest.versionName} verfügbar</span>
                <span className="block truncate text-[12px] text-t2-ink-2">{status || `Installiert: ${installedName}`}</span>
            </span>
            <button
                type="button"
                disabled={busy}
                onClick={() => {
                    setBusy(true);
                    setStatus('Lädt …');
                    getAndroidBridge()?.installUpdate(new URL(latest.url, window.location.origin).toString());
                }}
                className="flex shrink-0 items-center gap-1.5 rounded-ui bg-t2-accent px-3 py-1.5 text-xs font-semibold text-t2-bg disabled:opacity-50 cursor-pointer"
            >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                Aktualisieren
            </button>
            <button
                type="button"
                onClick={dismiss}
                aria-label="Hinweis schließen"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-ui text-t2-ink-3 hover:bg-t2-hover cursor-pointer"
            >
                <X className="h-4 w-4" />
            </button>
        </div>
    );
}

export default AndroidUpdateBanner;
