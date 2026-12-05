import { describe, it, expect, beforeEach, vi } from 'vitest';
import React, { act } from 'react';
import { buttonByText, click, deferred, isDanger, mount, showsLoading, submit, typeInto } from '@/components/UI/overlay/__tests__/dialogTestHelpers';

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }));
vi.mock('@/lib/feedback', () => ({ askConfirm: vi.fn(async () => true), notify: vi.fn(), notifyError: vi.fn() }));
vi.mock('@/lib/pinSecurity', () => ({
    verifyPin: vi.fn(async () => true),
    generateSalt: vi.fn(() => 'salt'),
    hashPin: vi.fn(async () => 'hash'),
    lockItem: vi.fn(),
    recordItemUnlock: vi.fn(),
}));

import * as pin from '@/lib/pinSecurity';
import PinPromptModal from '../PinPromptModal';
import SecuritySettingsModal from '../SecuritySettingsModal';

const settings = { has_custom_password: true, pwd_salt: 's', pin_hash: 'h', frequency: 'session' };
const noop = () => {};

beforeEach(() => {
    document.body.innerHTML = '';
    vi.clearAllMocks();
});

describe('security dialogs on the shared overlay', () => {
    it('pin prompt: unlock shows LoadingIndicator while the password is checked', async () => {
        const d = deferred<boolean>();
        vi.mocked(pin.verifyPin).mockReturnValue(d.promise);
        await mount(
            <PinPromptModal isOpen onClose={noop} onUnlock={noop} item={{ id: 'n1', title: 'Geheim', type: 'note', metadata: { security_settings: settings } } as never} />,
        );
        await typeInto(document.querySelector('input[aria-label="Passwort"]'), 'abc');
        await submit(document.querySelector('form'));
        const unlock = document.querySelector('button[type="submit"]') as HTMLButtonElement;
        expect(unlock.disabled).toBe(true);
        expect(showsLoading(unlock)).toBe(true);
        await act(async () => d.resolve(true));
    });

    it('settings: save shows LoadingIndicator while pending', async () => {
        const d = deferred();
        await mount(
            <SecuritySettingsModal isOpen onClose={noop} onSaveSettings={() => d.promise} item={{ id: 'n1', title: 'Geheim', type: 'note', metadata: { security_settings: settings } }} />,
        );
        await typeInto(document.querySelector('input[placeholder^="Aktuelle PIN"]'), 'old');
        await typeInto(document.querySelector('input[placeholder^="PIN / Passwort"]'), 'new');
        await click(buttonByText('Weiter'));
        await typeInto(document.querySelector('input[placeholder^="PIN erneut"]'), 'new');
        await click(buttonByText('Speichern'));
        const save = buttonByText('Speichern') as HTMLButtonElement;
        expect(save.disabled).toBe(true);
        expect(showsLoading(save)).toBe(true);
        await act(async () => d.resolve());
    });

    it('settings: remove protection uses the danger button', async () => {
        await mount(
            <SecuritySettingsModal isOpen onClose={noop} onSaveSettings={async () => {}} item={{ id: 'n1', title: 'Geheim', type: 'note', metadata: { security_settings: settings } }} />,
        );
        expect(isDanger(buttonByText('Schutz entfernen'))).toBe(true);
    });
});
