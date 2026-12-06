import { describe, it, expect, vi, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Dialog } from '../Dialog';
import { Overlay } from '../Overlay';
import { Sheet } from '../Sheet';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;

function render(ui: React.ReactElement) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => { root!.render(ui); });
}

function pressEscape() {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
}

afterEach(() => {
    act(() => { root?.unmount(); });
    host?.remove();
    root = null;
    host = null;
});

describe('Dialog', () => {
    it('schließt auf Escape', () => {
        const onClose = vi.fn();
        render(<Dialog open onClose={onClose} title="Test">Inhalt</Dialog>);
        pressEscape();
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('schließt bei isBusy nicht auf Escape', () => {
        const onClose = vi.fn();
        render(<Dialog open isBusy onClose={onClose} title="Test">Inhalt</Dialog>);
        pressEscape();
        expect(onClose).not.toHaveBeenCalled();
    });

    it('verschachtelt: nur das oberste Overlay reagiert auf Escape', () => {
        const outer = vi.fn();
        const inner = vi.fn();
        // The inner dialog opens later, from inside the outer one (the real use case).
        render(<Dialog open onClose={outer} title="Außen">Inhalt</Dialog>);
        act(() => {
            root!.render(
                <Dialog open onClose={outer} title="Außen">
                    <Dialog open onClose={inner} title="Innen">Inhalt</Dialog>
                </Dialog>,
            );
        });
        pressEscape();
        expect(inner).toHaveBeenCalledTimes(1);
        expect(outer).not.toHaveBeenCalled();
    });

    it('zeigt standardmäßig den X-Button und schließt per Klick', () => {
        const onClose = vi.fn();
        render(<Dialog open onClose={onClose} title="Test">Inhalt</Dialog>);
        const x = document.body.querySelector<HTMLButtonElement>('button[aria-label="Close dialog"]');
        expect(x).not.toBeNull();
        act(() => { x!.click(); });
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});

describe('Overlay focus', () => {
    function Opener({ open }: { open: boolean }) {
        return (
            <>
                <button type="button">Öffnen</button>
                <Overlay open={open} onClose={() => {}}>
                    <p>Text</p>
                    <button type="button">Innen</button>
                </Overlay>
            </>
        );
    }

    it('Öffnen setzt den Fokus ins Overlay, Schließen gibt ihn dem Öffner zurück', () => {
        render(<Opener open={false} />);
        const opener = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Öffnen')!;
        act(() => { opener.focus(); });
        act(() => { root!.render(<Opener open />); });
        expect(document.activeElement?.textContent).toBe('Innen');
        act(() => { root!.render(<Opener open={false} />); });
        expect(document.activeElement).toBe(opener);
    });

    it('ohne fokussierbares Element bekommt der Overlay-Container den Fokus', () => {
        render(<Overlay open onClose={() => {}}><p>Nur Text</p></Overlay>);
        const active = document.activeElement as HTMLElement;
        expect(active).not.toBe(document.body);
        expect(active.contains(document.body.querySelector('p'))).toBe(true);
    });

    it('autoFocus im Inhalt bleibt erhalten, der Öffner wird trotzdem wiederhergestellt', () => {
        function Auto({ open }: { open: boolean }) {
            return (
                <>
                    <button type="button">Öffnen</button>
                    <Overlay open={open} onClose={() => {}}>
                        <button type="button">Erster</button>
                        <input aria-label="feld" autoFocus />
                    </Overlay>
                </>
            );
        }
        render(<Auto open={false} />);
        const opener = document.querySelector('button')!;
        act(() => { opener.focus(); });
        act(() => { root!.render(<Auto open />); });
        expect(document.activeElement?.getAttribute('aria-label')).toBe('feld');
        act(() => { root!.render(<Auto open={false} />); });
        expect(document.activeElement).toBe(opener);
    });

    it('Sheet mit Textfeld als erstem Element: Fokus auf den Container, nicht auf das Feld (iOS-Tastatur)', () => {
        render(<Sheet open onClose={() => {}}><input aria-label="name" /><button type="button">OK</button></Sheet>);
        const active = document.activeElement as HTMLElement;
        expect(active.tagName).not.toBe('INPUT');
        expect(active.getAttribute('tabindex')).toBe('-1');
        expect(active.contains(document.body.querySelector('input'))).toBe(true);
    });
});
