import type { RecurrenceScope } from '@/lib/recurrence';
import type { ItemSecuritySettings } from '@/lib/pinSecurity';

/**
 * One queue for every question the app asks in a popup. Callers `await` an answer (`askPin`, `askRecurrenceScope`);
 * `DialogHost` (mounted once at the app root) shows the first request and settles it. Requests wait their turn instead
 * of replacing each other, and a request that nobody can answer resolves with `null` (nothing changes).
 */

export type ScopeAction = 'move' | 'delete';

/** The note or folder a PIN is asked for. */
export interface PinDialogItem {
    id: string;
    title: string;
    type: 'file' | 'folder' | 'canvas' | 'note';
    metadata?: {
        security_settings?: ItemSecuritySettings;
        has_custom_password?: boolean;
        pwd_salt?: string;
        pin_hash?: string;
        frequency?: ItemSecuritySettings['frequency'];
        [key: string]: unknown;
    };
}

export type DialogRequest =
    | { id: number; kind: 'scope'; action: ScopeAction; title: string; resolve: (scope: RecurrenceScope | null) => void }
    | {
          id: number;
          kind: 'pin';
          item: PinDialogItem;
          userEmail?: string;
          onOpenSecuritySettings?: () => void;
          resolve: (pin: string | null) => void;
      };

type NewRequest = DialogRequest extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never;

let queue: DialogRequest[] = [];
let current: DialogRequest | null = null;
let nextId = 1;
let hosts = 0;
const listeners = new Set<() => void>();

function publish(): void {
    current = queue[0] ?? null;
    listeners.forEach((fn) => fn());
}

/** For `useSyncExternalStore`. */
export function subscribeDialogs(fn: () => void): () => void {
    listeners.add(fn);
    return () => {
        listeners.delete(fn);
    };
}

export function getCurrentDialog(): DialogRequest | null {
    return current;
}

/** Called by `DialogHost` while it is mounted. Returns the cleanup. */
export function registerDialogHost(): () => void {
    hosts += 1;
    return () => {
        hosts -= 1;
        if (hosts === 0) {
            // Nobody is left to answer: settle everything with "cancelled" so no caller waits forever.
            const pending = queue;
            queue = [];
            pending.forEach((req) => (req.resolve as (v: null) => void)(null));
            publish();
        }
    };
}

function enqueue<T>(req: NewRequest, fallback: T): Promise<T> {
    return new Promise<T>((resolve) => {
        if (hosts === 0) {
            resolve(fallback);
            return;
        }
        queue.push({ ...req, id: nextId++, resolve } as DialogRequest);
        publish();
    });
}

/** Removes a request from the queue (the host calls it after it resolved the request). */
export function dismissDialog(id: number): void {
    const before = queue.length;
    queue = queue.filter((r) => r.id !== id);
    if (queue.length !== before) publish();
}

/** Asks whether a change applies to only this occurrence or to the whole series. `null` = cancelled. */
export function askRecurrenceScope(action: ScopeAction, title: string): Promise<RecurrenceScope | null> {
    return enqueue<RecurrenceScope | null>({ kind: 'scope', action, title, resolve: () => {} }, null);
}

/** Asks for the PIN / password of a protected item. Resolves with the PIN once it is verified, `null` when cancelled. */
export function askPin(
    item: PinDialogItem,
    options?: { userEmail?: string; onOpenSecuritySettings?: () => void },
): Promise<string | null> {
    return enqueue<string | null>(
        { kind: 'pin', item, userEmail: options?.userEmail, onOpenSecuritySettings: options?.onOpenSecuritySettings, resolve: () => {} },
        null,
    );
}
