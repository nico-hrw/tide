import { afterEach, describe, expect, it, vi } from 'vitest';
import { isDeviceNotification, showDeviceNotification } from '@/lib/deviceNotify';

afterEach(() => {
    vi.unstubAllGlobals();
    delete (window as unknown as { TideAndroid?: unknown }).TideAndroid;
});

describe('device notifications', () => {
    it('recognises what the server sends', () => {
        expect(isDeviceNotification({ title: 'a', body: 'b', link: 'mail' })).toBe(true);
        expect(isDeviceNotification({ title: 'a' })).toBe(false);
        expect(isDeviceNotification(null)).toBe(false);
    });
    it('uses the Android bridge when it is there', () => {
        const showNotification = vi.fn();
        (window as unknown as { TideAndroid: unknown }).TideAndroid = { showNotification };
        expect(showDeviceNotification({ title: 'Neue Mail von Prof. Schmidt', body: 'Klausurtermin' })).toBe(true);
        expect(showNotification).toHaveBeenCalledWith('Neue Mail von Prof. Schmidt', 'Klausurtermin');
    });
    it('falls back to the browser only with permission', () => {
        const created: unknown[] = [];
        class FakeNotification {
            static permission = 'granted';
            onclick: (() => void) | null = null;
            close = vi.fn();
            constructor(public title: string, public opts: unknown) { created.push([title, opts]); }
        }
        vi.stubGlobal('Notification', FakeNotification);
        expect(showDeviceNotification({ title: 'T', body: 'B', tag: 'mail:1' })).toBe(true);
        expect(created).toHaveLength(1);
        FakeNotification.permission = 'default';
        expect(showDeviceNotification({ title: 'T', body: 'B' })).toBe(false);
        expect(created).toHaveLength(1);
    });
    it('does nothing when no channel exists', () => {
        vi.stubGlobal('Notification', undefined);
        expect(showDeviceNotification({ title: 'T', body: 'B' })).toBe(false);
    });
    it('shortens very long texts', () => {
        const showNotification = vi.fn();
        (window as unknown as { TideAndroid: unknown }).TideAndroid = { showNotification };
        showDeviceNotification({ title: 'x'.repeat(500), body: 'y'.repeat(900) });
        const [t, b] = showNotification.mock.calls[0] as [string, string];
        expect(t.length).toBe(120);
        expect(b.length).toBe(300);
    });
});
