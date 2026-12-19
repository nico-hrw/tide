import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, X } from 'lucide-react';
import { Dialog } from '@/components/UI/overlay';
import type { NoteLayout } from '@/store/slices/types';
import { DEFAULT_PAGE, resolvePage, type SettingsPageId } from './settingsPages';
import { SettingsNav } from './SettingsNav';
import { AndroidAppCard } from './AndroidAppCard';
import { cx } from './ui/cx';
import { SettingsBusyContext } from './ui/busy';
import { useT, useTDynamic } from './useT';
import { AccountPage } from './pages/AccountPage';
import { AppearancePage } from './pages/AppearancePage';
import { CalendarPage } from './pages/CalendarPage';
import { TagsPage } from './pages/TagsPage';
import { NotesPage } from './pages/NotesPage';
import { TodosPage } from './pages/TodosPage';
import { WorkspacesPage } from './pages/WorkspacesPage';
import { ExtensionsPage } from './pages/ExtensionsPage';
import { AccessPage } from './pages/AccessPage';
import { AboutPage } from './pages/AboutPage';
import type { ProfileUser } from './account/ProfileSections';
import type { CalendarGroup } from './calendar/CalendarGroupsSection';
import type { TagDeleteOptions } from './tags/TagSettingsRow';

/** Akzeptiert auch die alten Tab-Ids ('info', 'debug'), die auf neue Seiten abgebildet werden. */
type SettingsTabId = SettingsPageId | 'info' | 'debug';

interface SettingsModalProps {
    isOpen: boolean;
    onClose: () => void;
    initialTab?: SettingsTabId;
    enabledExtensions: string[];
    onToggleExtension: (extensionId: string, enabled: boolean) => void;
    userProfile?: ProfileUser;
    onLogout?: () => void;
    noteLayout?: NoteLayout;
    onSetNoteLayout?: (layout: NoteLayout) => void;
    groups?: CalendarGroup[];
    hiddenGroupIds?: string[];
    onToggleGroupVisibility?: (id: string) => void;
    onUpdateGroup?: (id: string, updates: Partial<CalendarGroup>) => void;
    onShareGroup?: (e: React.MouseEvent, id: string) => void;
    onDeleteGroup?: (e: React.MouseEvent, id: string) => void;
    onDeleteGroupWithOptions?: (id: string, options: TagDeleteOptions) => void;
    onDeleteGroupEvents?: (id: string) => void;
    onCreateGroup?: (title: string, color?: string, effect?: string) => Promise<string | undefined>;
}

type MobileView = 'list' | 'page';

/**
 * Aeusserer Rahmen: der Inhalt wird nur eingehaengt, solange das Modal offen ist, und bei
 * einem anderen Sprung (initialTab) neu aufgebaut. So startet der Zustand immer sauber.
 */
export default function SettingsModal(props: SettingsModalProps) {
    if (!props.isOpen) return null;
    return <SettingsModalBody key={props.initialTab ?? DEFAULT_PAGE} {...props} />;
}

function SettingsModalBody({
    onClose,
    initialTab,
    enabledExtensions,
    onToggleExtension,
    userProfile,
    onLogout,
    noteLayout = 'normal',
    onSetNoteLayout,
    groups = [],
    hiddenGroupIds = [],
    onToggleGroupVisibility,
    onUpdateGroup,
    onDeleteGroup,
    onDeleteGroupWithOptions,
    onDeleteGroupEvents,
    onCreateGroup,
}: SettingsModalProps) {
    const t = useT();
    const td = useTDynamic();
    const [page, setPage] = useState<SettingsPageId>(resolvePage(initialTab));
    // true, solange eine Seite speichert: Escape und Klick daneben schliessen dann nicht
    const [busyCount, setBusyCount] = useState(0);
    const isBusy = busyCount > 0;
    const reportBusy = useCallback((busy: boolean) => setBusyCount((n) => Math.max(0, n + (busy ? 1 : -1))), []);
    const [subpage, setSubpage] = useState<string | null>(null);
    // Schmale Breite: erst die Liste, dann die Unterseite. Ein ausdruecklicher Sprung (nicht "account") oeffnet direkt die Seite.
    const [mobileView, setMobileView] = useState<MobileView>(initialTab && initialTab !== DEFAULT_PAGE ? 'page' : 'list');

    // Beim Seitenwechsel wieder nach oben springen
    const scrollRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        scrollRef.current?.scrollTo({ top: 0 });
    }, [page, subpage]);

    const select = (p: SettingsPageId) => {
        setPage(p);
        setSubpage(null);
        setMobileView('page');
    };

    const topTitle = mobileView === 'page' ? (subpage ? td(`ext.${subpage}.title`) : t(`nav.${page}`)) : t('title');
    const mobileBack = () => {
        if (subpage) setSubpage(null);
        else setMobileView('list');
    };

    return (
        <Dialog
            open
            onClose={onClose}
            title={t('title')}
            size="xl"
            isBusy={isBusy}
            bare
            className="-m-4 !h-dvh !w-[calc(100%+2rem)] !max-h-none !max-w-none !rounded-none !border-0 sm:!m-0 sm:!h-[min(760px,92vh)] sm:!w-full sm:!max-h-[calc(100vh-64px)] sm:!max-w-[1060px] sm:!rounded-[var(--radius-modal,24px)] sm:!border"
        >
            <SettingsBusyContext.Provider value={reportBusy}>
                <div className="flex h-full min-h-0 w-full bg-t2-bg text-[14px] leading-[1.45] text-t2-ink">
                    {/* Liste der Gruppen */}
                    <aside className={cx('min-h-0 w-full shrink-0 flex-col gap-2.5 overflow-y-auto bg-t2-sub px-4 py-[18px] sm:flex sm:w-[240px] sm:px-2.5 sm:py-3.5', mobileView === 'page' ? 'hidden' : 'flex')}>
                        <div className="flex items-center justify-between sm:block">
                            <h1 className="px-1 py-1.5 text-[28px] font-semibold tracking-[-0.02em] sm:px-2.5 sm:pb-0 sm:pt-1 sm:text-[17px]">{t('title')}</h1>
                            <button type="button" onClick={onClose} aria-label={t('common.close')} className="rounded-ui p-2 text-t2-ink-2 hover:bg-t2-hover sm:hidden">
                                <X className="h-5 w-5" />
                            </button>
                        </div>
                        <AndroidAppCard />
                        <SettingsNav active={page} onSelect={select} />
                    </aside>

                    {/* Seite */}
                    <div className={cx('relative min-h-0 min-w-0 flex-1 flex-col sm:flex', mobileView === 'list' ? 'hidden' : 'flex')}>
                        <div className="sticky top-0 z-10 flex min-h-[48px] items-center border-b border-t2-line-soft bg-t2-bg px-1.5 sm:hidden">
                            <button type="button" onClick={mobileBack} className="flex items-center gap-0.5 rounded-ui px-2 py-1.5 font-medium text-t2-accent">
                                <ChevronLeft className="h-[15px] w-[15px]" aria-hidden />
                                {subpage ? t('nav.extensions') : t('title')}
                            </button>
                            <b className="pointer-events-none absolute left-1/2 max-w-[40%] -translate-x-1/2 truncate font-semibold">{topTitle}</b>
                            <button type="button" onClick={onClose} aria-label={t('common.close')} className="ml-auto rounded-ui p-2 text-t2-ink-2 hover:bg-t2-hover">
                                <X className="h-5 w-5" />
                            </button>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label={t('common.close')}
                            className="absolute right-4 top-4 z-10 hidden h-9 w-9 items-center justify-center rounded-ui text-t2-ink-2 transition-colors hover:bg-t2-hover hover:text-t2-ink sm:flex"
                        >
                            <X className="h-[18px] w-[18px]" />
                        </button>

                        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
                            <div key={page} className="mx-auto max-w-[660px] px-5 pb-20 pt-[18px] sm:px-10 sm:pt-9 animate-in fade-in duration-150">
                                {page === 'account' && <AccountPage userProfile={userProfile} onClose={onClose} onLogout={onLogout} />}
                                {page === 'appearance' && <AppearancePage />}
                                {page === 'calendar' && <CalendarPage enabledExtensions={enabledExtensions} groups={groups} onCreateGroup={onCreateGroup} />}
                                {page === 'tags' && (
                                    <TagsPage
                                        enabledExtensions={enabledExtensions}
                                        groups={groups}
                                        hiddenGroupIds={hiddenGroupIds}
                                        onToggleGroupVisibility={onToggleGroupVisibility}
                                        onUpdateGroup={onUpdateGroup}
                                        onDeleteGroup={onDeleteGroup}
                                        onDeleteGroupWithOptions={onDeleteGroupWithOptions}
                                        onDeleteGroupEvents={onDeleteGroupEvents}
                                        onCreateGroup={onCreateGroup}
                                        onNavigate={select}
                                    />
                                )}
                                {page === 'notes' && <NotesPage noteLayout={noteLayout} onSetNoteLayout={onSetNoteLayout} />}
                                {page === 'todos' && <TodosPage enabledExtensions={enabledExtensions} onToggleExtension={onToggleExtension} />}
                                {page === 'workspaces' && <WorkspacesPage />}
                                {page === 'extensions' && (
                                    <ExtensionsPage
                                        enabledExtensions={enabledExtensions}
                                        onToggleExtension={onToggleExtension}
                                        groups={groups}
                                        subpage={subpage}
                                        onSubpage={setSubpage}
                                    />
                                )}
                                {page === 'access' && <AccessPage />}
                                {page === 'about' && <AboutPage />}
                            </div>
                        </div>
                    </div>
                </div>
            </SettingsBusyContext.Provider>
        </Dialog>
    );
}
