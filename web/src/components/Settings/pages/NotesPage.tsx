import React from 'react';
import { useDataStore } from '@/store/useDataStore';
import type { NoteLayout } from '@/store/slices/types';
import { useAnimatedEmojiEnabled, setAnimatedEmojiEnabled } from '@/lib/animatedEmoji';
import { SettingsCard, SettingsPage, SettingsPageHeader, SettingsRow, SettingsSection } from '../ui/SettingsLayout';
import { SelectField, Toggle } from '../ui/Controls';
import { useT } from '../useT';
import { NoteGraphView } from '../notes/NoteGraphView';

export interface NotesPageProps {
    noteLayout?: NoteLayout;
    onSetNoteLayout?: (layout: NoteLayout) => void;
}

const LAYOUTS = ['a4', 'thin', 'normal', 'wide', 'extra-wide'] as const;

export function NotesPage({ noteLayout, onSetNoteLayout }: NotesPageProps) {
    const t = useT();
    const animatedEmoji = useAnimatedEmojiEnabled();
    const {
        eventMentionStyle,
        setEventMentionStyle,
        eventMentionPreview,
        setEventMentionPreview,
        graphAnimation,
        setGraphAnimation,
        headingCollapseDefault,
        setHeadingCollapseDefault,
        availableSafes,
        journalWorkspaces,
        setJournalWorkspaces,
    } = useDataStore();

    const workspaces = Array.from(new Set(['main', ...availableSafes].map((s) => (s === 'Standard' ? 'main' : s))));

    const toggleJournalWorkspace = (ws: string) => {
        const isEnabled = journalWorkspaces.includes(ws);
        const next = isEnabled
            ? journalWorkspaces.filter((w) => w !== ws)
            : Array.from(new Set([...journalWorkspaces, ws]));
        setJournalWorkspaces(next);
    };

    return (
        <div>
            <SettingsPageHeader title={t('nav.notes')} lead={t('page.notes.lead')} />
            <SettingsPage>
                <SettingsSection title={t('notes.editor')} hint={t('notes.editorHint')}>
                    <SettingsCard>
                        <SettingsRow title={t('notes.layout')} description={t('notes.layoutDesc')}>
                            <SelectField<NoteLayout>
                                label={t('notes.layout')}
                                value={noteLayout ?? 'a4'}
                                onChange={(l) => onSetNoteLayout?.(l)}
                                options={LAYOUTS.map((l) => ({ value: l as NoteLayout, label: t(`notes.layout.${l}`) }))}
                            />
                        </SettingsRow>
                        <SettingsRow title={t('notes.emoji')} description={t('notes.emojiDesc')}>
                            <Toggle checked={animatedEmoji} onChange={setAnimatedEmojiEnabled} label={t('notes.emoji')} />
                        </SettingsRow>
                        <SettingsRow title={t('notes.headingCollapse')} description={t('notes.headingCollapseDesc')}>
                            <Toggle checked={headingCollapseDefault} onChange={setHeadingCollapseDefault} label={t('notes.headingCollapse')} />
                        </SettingsRow>
                    </SettingsCard>
                </SettingsSection>

                <SettingsSection title={t('notes.events')} hint={t('notes.eventsHint')}>
                    <SettingsCard>
                        <SettingsRow title={t('notes.eventStyle')} description={t('notes.eventStyleDesc')}>
                            <SelectField
                                label={t('notes.eventStyle')}
                                value={eventMentionStyle}
                                onChange={setEventMentionStyle}
                                options={[
                                    { value: 'calendar', label: t('notes.styleCalendar') },
                                    { value: 'blue', label: t('notes.styleUniform') },
                                ]}
                            />
                        </SettingsRow>
                        <SettingsRow title={t('notes.eventPreview')} description={t('notes.eventPreviewDesc')}>
                            <SelectField
                                label={t('notes.eventPreview')}
                                value={eventMentionPreview}
                                onChange={setEventMentionPreview}
                                options={[
                                    { value: 'always', label: t('notes.previewAlways') },
                                    { value: 'hover', label: t('notes.previewHover') },
                                    { value: 'off', label: t('notes.previewOff') },
                                ]}
                            />
                        </SettingsRow>
                    </SettingsCard>
                </SettingsSection>
                <SettingsSection title="Journal">
                    <SettingsCard>
                        <SettingsRow
                            title="In Workspaces anzeigen"
                            description="Lege fest, in welchen Workspaces der Journal-Ordner sichtbar ist."
                            wide
                        >
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                                {workspaces.map((ws) => (
                                    <label
                                        key={ws}
                                        className="inline-flex cursor-pointer items-center gap-2 text-[13.5px] text-t2-ink"
                                    >
                                        <input
                                            type="checkbox"
                                            checked={journalWorkspaces.includes(ws)}
                                            onChange={() => toggleJournalWorkspace(ws)}
                                            className="h-4 w-4 shrink-0 cursor-pointer accent-t2-accent"
                                        />
                                        <span>{ws === 'main' ? 'Standard' : ws}</span>
                                    </label>
                                ))}
                            </div>
                        </SettingsRow>
                    </SettingsCard>
                </SettingsSection>

                <SettingsSection title={t('notes.graph')} hint={t('notes.graphHint')}>
                    <SettingsCard>
                        <SettingsRow title={t('notes.graphAnimation')} description={t('notes.graphAnimationDesc')}>
                            <Toggle checked={graphAnimation} onChange={setGraphAnimation} label={t('notes.graphAnimation')} />
                        </SettingsRow>
                    </SettingsCard>
                    <NoteGraphView />
                </SettingsSection>
            </SettingsPage>
        </div>
    );
}
