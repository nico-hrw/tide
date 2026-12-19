"use client";

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CloudOff, RefreshCw, CheckCircle2, Wifi, ArrowUpRight } from 'lucide-react';
import { flushSyncQueue, getSyncQueue, initSyncQueueListener } from '@/lib/syncQueue';
import { requestPersistentStorage } from '@/lib/offline/store';

export default function CloudStatusBanner() {
    const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
    const [isCloudUnreachable, setIsCloudUnreachable] = useState(false);
    const [pendingCount, setPendingCount] = useState(0);
    const [isSyncing, setIsSyncing] = useState(false);
    const [justSynced, setJustSynced] = useState(false);
    const [isDismissed, setIsDismissed] = useState(false);
    const [cachedAt, setCachedAt] = useState<number | null>(null);

    useEffect(() => {
        initSyncQueueListener();
        // Ask quietly (no dialog) that the browser keeps the offline data on this device
        void requestPersistentStorage();

        // Check initial queue count
        getSyncQueue().then(queue => {
            setPendingCount(queue.length);
        });

        const handleOnline = () => {
            setIsOnline(true);
            setIsCloudUnreachable(false);
            setIsDismissed(false);
        };

        const handleOffline = () => {
            setIsOnline(false);
            setIsCloudUnreachable(true);
            setIsDismissed(false);
        };

        const handleTideOffline = (e: Event) => {
            const at = (e as CustomEvent<{ cachedAt?: number | null } | string>).detail;
            if (at && typeof at === 'object' && typeof at.cachedAt === 'number') setCachedAt(at.cachedAt);
            setIsCloudUnreachable(true);
            setIsDismissed(false);
        };

        const handleTideOnline = () => {
            setIsCloudUnreachable(false);
            setCachedAt(null);
        };

        const handleQueueUpdated = (e: Event) => {
            const count = (e as CustomEvent)?.detail?.pendingCount ?? 0;
            setPendingCount(count);
            if (count > 0) {
                setIsDismissed(false);
            }
        };

        const handleSyncing = () => {
            setIsSyncing(true);
            setJustSynced(false);
        };

        const handleSynced = (e: Event) => {
            setIsSyncing(false);
            const success = (e as CustomEvent)?.detail?.success ?? 0;
            if (success > 0) {
                setJustSynced(true);
                setTimeout(() => {
                    setJustSynced(false);
                }, 3500);
            }
        };

        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);
        window.addEventListener('tide-offline', handleTideOffline);
        window.addEventListener('tide-online', handleTideOnline);
        window.addEventListener('tide-sync-queue-updated', handleQueueUpdated);
        window.addEventListener('tide-syncing', handleSyncing);
        window.addEventListener('tide-synced', handleSynced);

        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
            window.removeEventListener('tide-offline', handleTideOffline);
            window.removeEventListener('tide-online', handleTideOnline);
            window.removeEventListener('tide-sync-queue-updated', handleQueueUpdated);
            window.removeEventListener('tide-syncing', handleSyncing);
            window.removeEventListener('tide-synced', handleSynced);
        };
    }, []);

    const showOffline = (!isOnline || isCloudUnreachable) && !justSynced;
    const showDismissedPill = isDismissed && !isSyncing && !justSynced && (showOffline || pendingCount > 0);
    const bannerState = !isDismissed && (showOffline || isSyncing || justSynced || pendingCount > 0)
        ? (showOffline ? 'offline' : isSyncing ? 'syncing' : justSynced ? 'synced' : null)
        : null;

    return (
        <>
            <div className="fixed top-[max(0.75rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-[999] pointer-events-none max-w-md w-[calc(100%-2rem)]">
                <AnimatePresence mode="wait">
                    {bannerState && (
                        <motion.div
                            key={bannerState}
                            initial={{ y: -12, opacity: 0 }}
                            animate={{ y: 0, opacity: 1 }}
                            exit={{ y: -12, opacity: 0 }}
                            transition={{ duration: 0.18, ease: 'easeOut' }}
                            className="pointer-events-auto"
                        >
                            {bannerState === 'offline' ? (
                                <div className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-2xl bg-amber-500/10 dark:bg-amber-500/15 border border-amber-500/25 backdrop-blur-xl shadow-xl text-amber-900 dark:text-amber-200 text-xs">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <div className="w-6 h-6 rounded-full bg-amber-500/20 flex items-center justify-center flex-shrink-0">
                                            <CloudOff size={13} className="text-amber-600 dark:text-amber-400" />
                                        </div>
                                        <div className="flex flex-col min-w-0">
                                            <span className="font-semibold truncate">
                                                {cachedAt
                                                    ? `Offline – Stand von ${new Date(cachedAt).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`
                                                    : 'Cloud nicht erreichbar · Offline-Stand aktiv'}
                                            </span>
                                            <span className="text-[11px] text-amber-700/80 dark:text-amber-300/80 truncate">
                                                {pendingCount > 0 
                                                    ? `${pendingCount} Änderung${pendingCount > 1 ? 'en' : ''} werden lokal gespeichert & später synchronisiert`
                                                    : 'Du kannst nahtlos weiterarbeiten, Daten werden lokal gesichert'}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-1.5 flex-shrink-0">
                                        <button
                                            onClick={() => flushSyncQueue()}
                                            disabled={isSyncing}
                                            className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-800 dark:text-amber-200 font-medium transition-colors flex items-center gap-1"
                                            title="Verbindung prüfen und synchronisieren"
                                        >
                                            <RefreshCw size={11} className={isSyncing ? 'animate-spin' : ''} />
                                            <span>Prüfen</span>
                                        </button>
                                        <button
                                            onClick={() => setIsDismissed(true)}
                                            className="p-1 rounded-md text-amber-700/60 hover:text-amber-800 dark:text-amber-300/60 dark:hover:text-amber-200 transition-colors"
                                            title="Ausblenden"
                                        >
                                            ✕
                                        </button>
                                    </div>
                                </div>
                            ) : bannerState === 'syncing' ? (
                                <div className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-2xl bg-t2-sub  border border-t2-accent backdrop-blur-xl shadow-xl text-t2-accent  text-xs">
                                    <div className="flex items-center gap-2.5">
                                        <div className="w-6 h-6 rounded-full bg-t2-sub flex items-center justify-center flex-shrink-0">
                                            <RefreshCw size={13} className="animate-spin text-t2-accent " />
                                        </div>
                                        <span className="font-medium">
                                            Synchronisiere {pendingCount} Änderung{pendingCount > 1 ? 'en' : ''} mit der Cloud...
                                        </span>
                                    </div>
                                </div>
                            ) : (
                                <div className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-2xl bg-emerald-500/10 dark:bg-emerald-500/15 border border-emerald-500/25 backdrop-blur-xl shadow-xl text-emerald-900 dark:text-emerald-200 text-xs">
                                    <div className="flex items-center gap-2.5">
                                        <div className="w-6 h-6 rounded-full bg-emerald-500/20 flex items-center justify-center flex-shrink-0">
                                            <CheckCircle2 size={13} className="text-emerald-600 dark:text-emerald-400" />
                                        </div>
                                        <span className="font-medium">
                                            Alle Daten erfolgreich synchronisiert
                                        </span>
                                    </div>
                                    <button
                                        onClick={() => setJustSynced(false)}
                                        className="p-1 rounded-md text-emerald-700/60 hover:text-emerald-800 dark:text-emerald-300/60 transition-colors"
                                    >
                                        ✕
                                    </button>
                                </div>
                            )}
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>
            <AnimatePresence>
                {showDismissedPill && (
                    <motion.button
                        key="dismissed-pill"
                        initial={{ opacity: 0, y: 8, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 8, scale: 0.95 }}
                        transition={{ duration: 0.18, ease: 'easeOut' }}
                        onClick={() => setIsDismissed(false)}
                        className="hidden md:flex fixed bottom-4 right-4 z-[999] items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs font-medium backdrop-blur-md shadow-lg hover:bg-amber-500/25 transition-colors"
                        title="Offline-Status anzeigen"
                    >
                        <CloudOff size={13} />
                        <span>Offline {pendingCount > 0 ? `(${pendingCount})` : ''}</span>
                    </motion.button>
                )}
            </AnimatePresence>
        </>
    );
}
