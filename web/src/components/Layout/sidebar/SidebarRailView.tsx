'use client';

import React from 'react';
import { motion } from 'framer-motion';
import { BookOpen, FileText, Folder, Home, Layers, Users } from 'lucide-react';
import DT from '@/lib/designTokens';
import {
    CandyCaneIcon,
    CookieIcon,
    GingerbreadHouseIcon,
    useIsChristmasTheme,
} from '@/components/Theme/ChristmasDecorations';
import type { DecryptedFile } from './types';

interface SidebarRailViewProps {
    activeTabId?: string;
    journalFolder?: DecryptedFile;
    orderedItems: DecryptedFile[];
    onOpenHome?: () => void;
    onOpenSocial?: () => void;
    hasSocialNotification?: boolean;
    onExpandRail?: () => void;
    onSelectFile: (fileId: string, title: string) => void;
}

const RAIL_BTN =
    'relative flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] transition-colors cursor-pointer select-none';

/**
 * Variante B: 56px icon rail for Mail tab — core nav + flat top-level folders/notes without nested indentation.
 */
export default function SidebarRailView({
    activeTabId,
    journalFolder,
    orderedItems,
    onOpenHome,
    onOpenSocial,
    hasSocialNotification,
    onExpandRail,
    onSelectFile,
}: SidebarRailViewProps) {
    const isChristmas = useIsChristmasTheme();

    return (
        <div className="flex flex-1 min-h-0 w-full flex-col items-center py-0.5">
            <nav aria-label="Bereiche" className="flex flex-col items-center gap-1">
                {onOpenHome && (
                    <motion.button
                        type="button"
                        onClick={onOpenHome}
                        title="Home"
                        aria-label="Home"
                        aria-current={activeTabId === 'home' ? 'page' : undefined}
                        whileHover={{ scale: 1.07 }}
                        whileTap={{ scale: 0.94 }}
                        transition={DT.motion.springSnappy}
                        className={`${RAIL_BTN} ${
                            activeTabId === 'home'
                                ? 'bg-t2-sub text-t2-ink'
                                : 'text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink'
                        }`}
                    >
                        {isChristmas ? (
                            <GingerbreadHouseIcon size={17} />
                        ) : (
                            <Home size={17} aria-hidden="true" />
                        )}
                    </motion.button>
                )}

                <motion.button
                    type="button"
                    onClick={onOpenSocial ?? onExpandRail}
                    title="Social"
                    aria-label="Social"
                    aria-current={activeTabId === 'social' ? 'page' : undefined}
                    whileHover={{ scale: 1.07 }}
                    whileTap={{ scale: 0.94 }}
                    transition={DT.motion.springSnappy}
                    className={`${RAIL_BTN} ${
                        activeTabId === 'social'
                            ? 'bg-t2-sub text-t2-ink'
                            : 'text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink'
                    }`}
                >
                    <span className="relative flex items-center justify-center">
                        <Users size={17} aria-hidden="true" />
                        {hasSocialNotification && (
                            <span
                                className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-black dark:bg-white ring-1 ring-[var(--sidebar-bg)]"
                                aria-label="Neue Benachrichtigungen"
                            />
                        )}
                    </span>
                </motion.button>

                <motion.button
                    type="button"
                    onClick={onExpandRail}
                    title="Workspaces"
                    aria-label="Workspaces"
                    whileHover={{ scale: 1.07 }}
                    whileTap={{ scale: 0.94 }}
                    transition={DT.motion.springSnappy}
                    className={`${RAIL_BTN} text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink`}
                >
                    {isChristmas ? (
                        <CandyCaneIcon size={17} />
                    ) : (
                        <Layers size={17} aria-hidden="true" />
                    )}
                </motion.button>
            </nav>

            <div className="my-2 h-px w-6 shrink-0 bg-t2-line-soft" role="separator" />

            <div className="flex flex-1 min-h-0 w-full flex-col items-center gap-1 overflow-y-auto no-scrollbar py-0.5">
                {journalFolder && (
                    <motion.button
                        type="button"
                        onClick={onExpandRail}
                        title={journalFolder.title || 'Journal'}
                        aria-label={journalFolder.title || 'Journal'}
                        whileHover={{ scale: 1.07 }}
                        whileTap={{ scale: 0.94 }}
                        transition={DT.motion.springSnappy}
                        className={`${RAIL_BTN} text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink`}
                    >
                        <BookOpen size={17} aria-hidden="true" />
                    </motion.button>
                )}

                {orderedItems.map((item) => {
                    const isFolder = item.type === 'folder';
                    const isActive = !isFolder && activeTabId === item.id;
                    const label = item.title || (isFolder ? 'Ordner' : 'Notiz');

                    return (
                        <motion.button
                            key={item.id}
                            type="button"
                            onClick={() => {
                                if (isFolder) {
                                    onExpandRail?.();
                                } else {
                                    onSelectFile(item.id, item.title);
                                }
                            }}
                            title={label}
                            aria-label={label}
                            aria-current={isActive ? 'page' : undefined}
                            whileHover={{ scale: 1.07 }}
                            whileTap={{ scale: 0.94 }}
                            transition={DT.motion.springSnappy}
                            className={`${RAIL_BTN} ${
                                isActive
                                    ? 'bg-t2-sub text-t2-ink'
                                    : 'text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink'
                            }`}
                        >
                            {isFolder ? (
                                <Folder
                                    size={17}
                                    aria-hidden="true"
                                    style={item.color ? { color: item.color } : undefined}
                                />
                            ) : (
                                <FileText size={16} aria-hidden="true" />
                            )}
                        </motion.button>
                    );
                })}
            </div>
        </div>
    );
}
