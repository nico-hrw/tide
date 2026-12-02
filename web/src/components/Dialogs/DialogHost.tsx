"use client";

import React, { useEffect, useSyncExternalStore } from 'react';
import { dismissDialog, getCurrentDialog, registerDialogHost, subscribeDialogs } from '@/lib/dialogHost';
import { RecurrenceScopeView } from '@/components/Calendar/RecurrenceScopeDialog';
import PinPromptModal from '@/components/Security/PinPromptModal';

/**
 * The one place where the queued questions of `lib/dialogHost.ts` are shown, one at a time.
 * Mounted once at the app root; every `askPin` / `askRecurrenceScope` call is answered here.
 */
export function DialogHost() {
    useEffect(() => registerDialogHost(), []);
    const request = useSyncExternalStore(subscribeDialogs, getCurrentDialog, () => null);
    if (!request) return null;

    if (request.kind === 'scope') {
        return (
            <RecurrenceScopeView
                key={request.id}
                action={request.action}
                title={request.title}
                onAnswer={(scope) => {
                    request.resolve(scope);
                    dismissDialog(request.id);
                }}
            />
        );
    }

    const finish = (pin: string | null) => {
        request.resolve(pin);
        dismissDialog(request.id);
    };
    return (
        <PinPromptModal
            key={request.id}
            isOpen
            item={request.item}
            userEmail={request.userEmail}
            onUnlock={(pin) => finish(pin)}
            onClose={() => finish(null)}
            onOpenSecuritySettings={request.onOpenSecuritySettings}
        />
    );
}

export default DialogHost;
