import { describe, it, expect, vi, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn(() => new Promise(() => {})) }));

import { ProfileSections } from '../account/ProfileSections';
import { SettingsBusyContext } from '../ui/busy';
import { useT } from '../useT';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;
let saveLabel = '';

function Labels() {
    saveLabel = useT()('profile.save');
    return null;
}

afterEach(() => {
    act(() => { root?.unmount(); });
    host?.remove();
    root = null;
    host = null;
});

describe('ProfileSections', () => {
    it('meldet dem Einstellungs-Dialog busy, solange das Profil gespeichert wird', () => {
        const report = vi.fn();
        host = document.createElement('div');
        document.body.appendChild(host);
        root = createRoot(host);
        act(() => {
            root!.render(
                <SettingsBusyContext.Provider value={report}>
                    <Labels />
                    <ProfileSections userProfile={{ username: 'a', email: 'a@b.c' }} />
                </SettingsBusyContext.Provider>,
            );
        });
        expect(report).not.toHaveBeenCalled();
        const save = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === saveLabel);
        expect(save).toBeDefined();
        act(() => { save!.click(); });
        expect(report).toHaveBeenCalledWith(true);
    });
});
