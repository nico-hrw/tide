"use client";

import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';

/** Mobile-Einstellungen: bietet die Android-App zum Download an (nicht in der App selbst). */
export function AndroidAppCard() {
    const [visible, setVisible] = useState(false);

    useEffect(() => {
        setVisible(!/TideAndroid/i.test(navigator.userAgent));
    }, []);

    if (!visible) return null;

    return (
        <a
            href="/tide.apk"
            download="tide.apk"
            className="flex items-center gap-3 rounded-modal bg-t2-bg p-3 text-t2-ink ring-1 ring-t2-line sm:hidden"
        >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ui bg-t2-accent text-t2-bg">
                <Download className="h-[18px] w-[18px]" aria-hidden />
            </span>
            <span className="min-w-0">
                <span className="block truncate font-semibold">Tide für Android</span>
                <span className="block truncate text-[12px] text-t2-ink-2">App mit Widget und Benachrichtigungen laden (APK)</span>
            </span>
        </a>
    );
}
