/**
 * Feature detection and the WebAuthn PRF extension.
 *
 * PRF input: one fixed, app-wide value. For a discoverable sign-in the browser does not know in
 * advance which passkey the user picks, and `evalByCredential` needs a non-empty allow list, so a
 * per-credential input cannot be sent. The PRF output is still secret and different per credential;
 * each envelope adds its own random HKDF salt. The input is stored in the envelope (`prfSalt`) so
 * it could change later.
 */

export const PRF_INPUT_LABEL = 'tide-vault-prf-v1';

export function prfInput(): Uint8Array<ArrayBuffer> {
    const encoded = new TextEncoder().encode(PRF_INPUT_LABEL);
    const out = new Uint8Array(new ArrayBuffer(encoded.length));
    out.set(encoded);
    return out;
}

export const PASSKEY_READY_EVENT = 'tide-passkey-ready';

/** WebAuthn API present at all (old browsers and non-secure contexts: false). */
export function isWebAuthnAvailable(): boolean {
    return typeof window !== 'undefined' && typeof window.PublicKeyCredential === 'function' && !!navigator.credentials;
}

/**
 * Subscribes to late WebAuthn availability (e.g. Android WebView injecting Passkeys.SHIM after
 * React hydration). Zero overhead when WebAuthn is already available.
 */
export function subscribeWebAuthnAvailable(onStoreChange: () => void): () => void {
    if (typeof window === 'undefined' || isWebAuthnAvailable()) {
        return () => undefined;
    }

    let timer: ReturnType<typeof setInterval> | undefined;
    let done = false;

    const cleanup = () => {
        window.removeEventListener(PASSKEY_READY_EVENT, check);
        window.removeEventListener('load', check);
        if (timer !== undefined) {
            clearInterval(timer);
            timer = undefined;
        }
    };

    const check = () => {
        if (done || !isWebAuthnAvailable()) return;
        done = true;
        cleanup();
        onStoreChange();
    };

    window.addEventListener(PASSKEY_READY_EVENT, check);
    window.addEventListener('load', check);

    const isAndroidWebView =
        (typeof navigator !== 'undefined' && /TideAndroid/i.test(navigator.userAgent)) ||
        '_TideNative' in window;

    if (isAndroidWebView) {
        let attempts = 0;
        timer = setInterval(() => {
            attempts++;
            check();
            if (!done && attempts >= 50 && timer !== undefined) {
                clearInterval(timer);
                timer = undefined;
            }
        }, 100);
    }

    return () => {
        done = true;
        cleanup();
    };
}

interface PrfOutputs {
    enabled?: boolean;
    results?: { first?: BufferSource };
}

function prfOutputs(cred: PublicKeyCredential): PrfOutputs | undefined {
    const ext = cred.getClientExtensionResults() as unknown as { prf?: PrfOutputs };
    return ext.prf;
}

/** The PRF result of a create()/get() call, or null when the platform gave none. */
export function prfResult(cred: PublicKeyCredential): ArrayBuffer | null {
    const first = prfOutputs(cred)?.results?.first;
    if (!first) return null;
    if (first instanceof ArrayBuffer) return first;
    const view = first as ArrayBufferView;
    return new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice().buffer;
}

/** false only when the platform explicitly said the credential has no PRF. */
export function prfMaybeEnabled(cred: PublicKeyCredential): boolean {
    return prfOutputs(cred)?.enabled !== false;
}

/** The `extensions` member that asks for the PRF output. */
export function prfExtension(): AuthenticationExtensionsClientInputs {
    return { prf: { eval: { first: prfInput() } } } as unknown as AuthenticationExtensionsClientInputs;
}

/** Tells the platform to forget a passkey the server never stored (if the browser supports it). */
export async function forgetUnusedPasskey(rpId: string, credentialId: string): Promise<void> {
    const pkc = window.PublicKeyCredential as unknown as { signalUnknownCredential?: (o: { rpId: string; credentialId: string }) => Promise<void> };
    try {
        await pkc.signalUnknownCredential?.({ rpId, credentialId });
    } catch {
        // best effort only
    }
}
