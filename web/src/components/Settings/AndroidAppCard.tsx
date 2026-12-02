"use client";

import React, { useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { getAndroidBridge, isAndroidApp, readAndroidInfo } from '@/lib/androidBridge';

interface LatestVersion {
    versionCode: number;
    versionName: string;
    url: string;
}

const CARD = 'flex w-full items-center gap-3 rounded-modal bg-t2-bg p-3 text-left text-t2-ink ring-1 ring-t2-line sm:hidden';

function Icon({ children }: { children: React.ReactNode }) {
    return <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ui bg-t2-accent text-t2-bg">{children}</span>;
}

/** Mobile-Einstellungen: im Browser der APK-Download, in der Android-App die Update-Prüfung. */
export function AndroidAppCard() {
    const [inApp, setInApp] = useState<boolean | null>(null);
    const [latest, setLatest] = useState<LatestVersion | null>(null);
    const [installed, setInstalled] = useState<{ code: number; name: string } | null>(null);
    const [status, setStatus] = useState('');

    useEffect(() => {
        const app = isAndroidApp();
        setInApp(app);
        if (!app) return;
        const info = readAndroidInfo();
        if (info) setInstalled({ code: info.versionCode, name: info.version });
        fetch('/android-version.json', { cache: 'no-store' })
            .then((r) => (r.ok ? (r.json() as Promise<LatestVersion>) : null))
            .then((v) => v && setLatest(v))
            .catch(() => undefined);
        const onEvent = (e: Event) => {
            const d = (e as CustomEvent<{ type: string; percent?: number; message?: string }>).detail;
            if (d.type === 'updateProgress') setStatus(d.percent != null && d.percent >= 0 ? `Lädt … ${d.percent} %` : 'Lädt …');
            if (d.type === 'updateNeedsPermission') setStatus('Bitte „Installieren erlauben“ aktivieren und zurückkehren');
            if (d.type === 'updateInstalling') setStatus('Installation gestartet');
            if (d.type === 'updateError') setStatus(`Fehlgeschlagen: ${d.message ?? ''}`);
        };
        window.addEventListener('tide-android', onEvent);
        return () => window.removeEventListener('tide-android', onEvent);
    }, []);

    if (inApp === null) return null;

    if (!inApp) {
        return (
            <a href="/tide.apk" download="tide.apk" className={CARD}>
                <Icon><Download className="h-[18px] w-[18px]" aria-hidden /></Icon>
                <span className="min-w-0">
                    <span className="block truncate font-semibold">Tide für Android</span>
                    <span className="block truncate text-[12px] text-t2-ink-2">App mit Widget und Benachrichtigungen laden (APK)</span>
                </span>
            </a>
        );
    }

    if (!installed || !latest) return null;
    const newer = latest.versionCode > installed.code;
    return (
        <button
            type="button"
            disabled={!newer}
            onClick={() => {
                setStatus('Lädt …');
                getAndroidBridge()?.installUpdate(new URL(latest.url, window.location.origin).toString());
            }}
            className={CARD}
        >
            <Icon><RefreshCw className="h-[18px] w-[18px]" aria-hidden /></Icon>
            <span className="min-w-0">
                <span className="block truncate font-semibold">{newer ? `Update auf ${latest.versionName} installieren` : 'Tide für Android ist aktuell'}</span>
                <span className="block truncate text-[12px] text-t2-ink-2">{status || `Installiert: ${installed.name}`}</span>
            </span>
        </button>
    );
}
