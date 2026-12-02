"use client";

import { useEffect, useRef } from 'react';
import { useDataStore } from '@/store/useDataStore';
import type { CalendarEvent } from '@/lib/calendarUtils';
import { mayPersistSession } from '@/lib/sessionState';
import { buildPlan, buildWidget, getAndroidBridge, wipeAndroidData } from '@/lib/androidBridge';

const RESYNC_MS = 30 * 60_000;
const SESSION_CHECK_MS = 15_000;

function signedIn(): boolean {
    try {
        return !!(sessionStorage.getItem('tide_user_id') || localStorage.getItem('tide_user_id'));
    } catch {
        return false;
    }
}

/** Gibt Termine und Todos an die Android-App weiter (Erinnerungen, Widget). Rendert nichts. */
export function AndroidBridgeSync() {
    const events = useDataStore((s) => s.events);
    const tasks = useDataStore((s) => s.tasks);
    const last = useRef('');

    useEffect(() => {
        const sync = () => {
            const api = getAndroidBridge();
            if (!api) return;
            // Fail closed: without a signed-in user (any logout path, forced or not) nothing stays on the device.
            if (!mayPersistSession() || !signedIn()) {
                if (last.current !== 'wiped') { last.current = 'wiped'; wipeAndroidData(); }
                return;
            }
            const evs = events as unknown as CalendarEvent[];
            const plan = JSON.stringify(buildPlan(evs, tasks));
            const widget = JSON.stringify(buildWidget(evs, tasks));
            const sig = plan + widget;
            if (sig === last.current) return;
            last.current = sig;
            api.scheduleNotifications(plan);
            api.updateWidget(widget);
        };
        const timer = setTimeout(sync, 1000);
        const interval = setInterval(() => { last.current = ''; sync(); }, RESYNC_MS);
        const check = setInterval(() => { if (!signedIn()) sync(); }, SESSION_CHECK_MS);
        const onVisible = () => { if (document.visibilityState === 'visible') sync(); };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            clearTimeout(timer);
            clearInterval(interval);
            clearInterval(check);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [events, tasks]);

    return null;
}
