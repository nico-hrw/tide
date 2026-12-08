/** One selectable option of a dropdown. Each option has its own color. */
export interface DropdownOption {
    id: string;
    label: string;
    /** Hex color of the inline chip while this option is selected. */
    color: string;
}

/** A user-defined dropdown kept in the central registry. Inline nodes reference it by `id`. */
export interface DropdownDef {
    id: string;
    name: string;
    options: DropdownOption[];
}

/** Where the registry lives (an encrypted file in production, a fake in tests). */
export interface DropdownStorage {
    load(): Promise<DropdownDef[]>;
    save(defs: DropdownDef[]): Promise<void>;
}

/**
 * Preset colors for options, two shades per hue (light and strong). New options take them in turn.
 * The first entry is the fallback for damaged data.
 */
export const DROPDOWN_PALETTE = [
    '#E6F1FB', '#B5D4F4', // blue
    '#EAF3DE', '#97C459', // green
    '#FAEEDA', '#FAC775', // amber
    '#FBEAF0', '#ED93B1', // pink
    '#EEEDFE', '#AFA9EC', // purple
    '#FCEBEB', '#F09595', // red
    '#E1F5EE', '#5DCAA5', // teal
    '#F1EFE8', '#B4B2A9', // gray
];
export const FALLBACK_COLOR = DROPDOWN_PALETTE[0];

const HEX = /^#[0-9a-fA-F]{6}$/;

export function isHexColor(value: unknown): value is string {
    return typeof value === 'string' && HEX.test(value);
}

/** Dark or white text, whichever reads better on the given background color. */
export function inkOn(color: string): string {
    const c = isHexColor(color) ? color : FALLBACK_COLOR;
    const r = parseInt(c.slice(1, 3), 16);
    const g = parseInt(c.slice(3, 5), 16);
    const b = parseInt(c.slice(5, 7), 16);
    return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#0E0E10' : '#FFFFFF';
}

/** Accepts only well-formed entries so a damaged file cannot inject arbitrary values into the editor. */
export function isDropdownDef(v: unknown): v is DropdownDef {
    if (!v || typeof v !== 'object') return false;
    const d = v as Partial<DropdownDef>;
    if (typeof d.id !== 'string' || typeof d.name !== 'string') return false;
    if (!Array.isArray(d.options)) return false;
    return d.options.every(
        (o) => !!o && typeof o === 'object'
            && typeof (o as DropdownOption).id === 'string'
            && typeof (o as DropdownOption).label === 'string'
            && isHexColor((o as DropdownOption).color),
    );
}

/**
 * Reads one stored entry. Older entries had a single color on the dropdown itself; it becomes the color of every
 * option that has none, so nothing already saved changes its look.
 */
function normalizeDropdownDef(v: unknown): DropdownDef | null {
    if (!v || typeof v !== 'object') return null;
    const legacy = v as { color?: unknown; options?: unknown };
    if (!Array.isArray(legacy.options)) return null;
    const options = legacy.options.map((o) => {
        if (!o || typeof o !== 'object') return o;
        const opt = o as Partial<DropdownOption>;
        return isHexColor(opt.color) ? opt : { ...opt, color: isHexColor(legacy.color) ? legacy.color : FALLBACK_COLOR };
    });
    const def = { id: (v as { id?: unknown }).id, name: (v as { name?: unknown }).name, options };
    return isDropdownDef(def) ? def : null;
}

export function parseDropdownDefs(raw: unknown): DropdownDef[] {
    if (!Array.isArray(raw)) return [];
    return raw.map(normalizeDropdownDef).filter((d): d is DropdownDef => d !== null);
}

export function newDropdownId(): string {
    return globalThis.crypto.randomUUID();
}

/** A new option with the next palette color. */
export function newOption(index: number): DropdownOption {
    return { id: newDropdownId(), label: `Option ${index}`, color: DROPDOWN_PALETTE[(index - 1) % DROPDOWN_PALETTE.length] };
}

/** A fresh dropdown with one option, used as the starting point of every editor. */
export function newDropdownDraft(): DropdownDef {
    return { id: newDropdownId(), name: 'Neues Dropdown', options: [newOption(1)] };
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

    /** Loads once; after a failed load the next call tries again. */
    async ensureLoaded(): Promise<void> {
        if (this.loaded) return;
        this.defs = parseDropdownDefs(await this.storage.load());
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
            const fresh = parseDropdownDefs(await this.storage.load());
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
