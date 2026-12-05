import { afterEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { mount, flush, deferred, buttonByText, showsLoading, typeInto } from '@/components/UI/overlay/__tests__/dialogTestHelpers';

vi.mock('framer-motion', async () => {
    const React = await import('react');
    const MOTION_PROPS = ['initial', 'animate', 'exit', 'transition', 'drag', 'dragConstraints', 'dragElastic', 'onDragEnd'];
    const strip = (props: Record<string, unknown>) => Object.fromEntries(Object.entries(props).filter(([k]) => !MOTION_PROPS.includes(k)));
    return { motion: { div: (props: Record<string, unknown>) => React.createElement('div', strip(props)) }, AnimatePresence: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children) };
});

vi.mock('@/lib/tagPrompt', () => ({ needsNoTagConfirm: () => false, defaultTagIds: () => [] }));

import { MobileCreateModal } from '../MobileCreateModal';

afterEach(() => { document.body.innerHTML = ''; document.body.style.overflow = ''; });

describe('MobileCreateModal save button', () => {
    it('shows LoadingIndicator while the todo is saving', async () => {
        const d = deferred();
        await mount(
            <MobileCreateModal isOpen mode="todo" initialDate={new Date()} themes={[]} onClose={() => {}} onSaveTodo={() => d.promise} />,
        );
        const input = document.querySelector('input[type="text"], input:not([type])') as HTMLInputElement;
        await typeInto(input, 'Aufgabe');
        const save = buttonByText('Hinzufügen')!;
        expect(showsLoading(save)).toBe(false);
        await act(async () => { save.click(); });
        const pending = document.querySelector('button[disabled]');
        expect(showsLoading(pending)).toBe(true);
        await act(async () => { d.resolve(); });
        await flush();
    });
});
