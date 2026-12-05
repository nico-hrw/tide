import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export async function mount(element: React.ReactElement) {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(element));
    await flush();
    return root;
}

export const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

export function deferred<T = void>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => { resolve = r; });
    return { promise, resolve };
}

export const buttons = () => [...document.querySelectorAll('button')] as HTMLButtonElement[];
export const buttonByText = (text: string) => buttons().find((b) => (b.textContent ?? '').includes(text));
/** True when the button shows the shared LoadingIndicator. */
export const showsLoading = (el: Element | null | undefined) => !!el?.querySelector('[role="status"][aria-label="Lädt"]');
/** The shared danger button paints itself with the overlay danger variable. */
export const isDanger = (el: Element | null | undefined) => (el?.getAttribute('style') ?? '').includes('--overlay-danger');

export async function submit(form: Element | null) {
    await act(async () => { form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
}

export async function click(el: Element | null | undefined) {
    await act(async () => { (el as HTMLElement | undefined)?.click(); });
}

export async function typeInto(el: Element | null, value: string) {
    const input = el as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
        setter.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
}
