/** One selectable option of a dropdown. */
export interface DropdownOption {
    id: string;
    label: string;
}

/** A user-defined dropdown kept in the central registry. Inline nodes reference it by `id`. */
export interface DropdownDef {
    id: string;
    name: string;
    /** Hex color of the inline chip. */
    color: string;
    options: DropdownOption[];
}

/** Where the registry lives (an encrypted file in production, a fake in tests). */
export interface DropdownStorage {
    load(): Promise<DropdownDef[]>;
    save(defs: DropdownDef[]): Promise<void>;
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Accepts only well-formed entries so a damaged file cannot inject arbitrary values into the editor. */
export function isDropdownDef(v: unknown): v is DropdownDef {
    if (!v || typeof v !== 'object') return false;
    const d = v as Partial<DropdownDef>;
    if (typeof d.id !== 'string' || typeof d.name !== 'string') return false;
    if (typeof d.color !== 'string' || !HEX.test(d.color)) return false;
    if (!Array.isArray(d.options)) return false;
    return d.options.every(
        (o) => !!o && typeof o === 'object' && typeof (o as DropdownOption).id === 'string' && typeof (o as DropdownOption).label === 'string',
    );
}

export function parseDropdownDefs(raw: unknown): DropdownDef[] {
    if (!Array.isArray(raw)) return [];
    return raw.filter(isDropdownDef);
}

/**
 * Central registry of user dropdowns. Keeps an in-memory copy for synchronous lookups from the editor and writes
 * read-modify-write so edits made on another device are not overwritten.
 */
export class DropdownRegistry {
    private defs: DropdownDef[] = [];
    private loaded = false;
    private listeners = new Set<() => void>();
    private chain: Promise<unknown> = Promise.resolve();

    constructor(private readonly storage: DropdownStorage) {}

    /** Synchronous snapshot for the editor. Empty until `ensureLoaded` has finished. */
    definitions(): DropdownDef[] {
        return this.defs;
    }

    get(id: string): DropdownDef | undefined {
        return this.defs.find((d) => d.id === id);
    }

    subscribe(cb: () => void): () => void {
        this.listeners.add(cb);
        return () => { this.listeners.delete(cb); };
    }

    async ensureLoaded(): Promise<void> {
        if (this.loaded) return;
        this.defs = await this.storage.load();
        this.loaded = true;
        this.emit();
    }

    /** Replaces one dropdown (or adds it) and saves the whole registry. */
    upsert(def: DropdownDef): Promise<void> {
        return this.mutate((list) => [...list.filter((d) => d.id !== def.id), def]);
    }

    remove(id: string): Promise<void> {
        return this.mutate((list) => list.filter((d) => d.id !== id));
    }

    private mutate(fn: (list: DropdownDef[]) => DropdownDef[]): Promise<void> {
        const run = this.chain.then(async () => {
            await this.ensureLoaded();
            // Reload before writing so changes from another device are kept.
            const fresh = await this.storage.load();
            const next = fn(fresh);
            await this.storage.save(next);
            this.defs = next;
            this.emit();
        });
        this.chain = run.catch(() => undefined);
        return run;
    }

    private emit(): void {
        this.listeners.forEach((cb) => cb());
    }
}

export function newDropdownId(): string {
    return globalThis.crypto.randomUUID();
}
