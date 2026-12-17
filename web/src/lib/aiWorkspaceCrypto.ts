import { apiFetch } from "@/lib/api";
import { arrayBufferToBase64, base64ToArrayBuffer } from "@/lib/crypto";
import { unwrapDEKData, wrapDEKData, type AccessKeysMap } from "@/lib/cryptoV2";

export type AIAccessMode = "inherit" | "allow" | "deny";

export interface AIWorkspaceKeyRecord {
    user_id: string;
    workspace: string;
    wrapped_wak: string;
    key_version: number;
}

export interface SyncNoteItem {
    id: string;
    type?: string;
    parent_id?: string | null;
    safe?: string;
    visibility?: string;
    unencrypted?: boolean;
    version?: number;
    access_keys?: AccessKeysMap | string | null;
    metadata?: Record<string, unknown> | null;
}

function isUnencryptedNote(note: SyncNoteItem): boolean {
    return note.visibility === "public" || note.unencrypted === true || note.metadata?.unencrypted === true;
}

/** Generates a random 256-bit AES-GCM Workspace AI Key (WAK). */
export async function generateWAK(): Promise<CryptoKey> {
    return window.crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
}

/** Wraps WAK with the user's RSA-OAEP public key so any logged-in session can unwrap it. */
export async function wrapWAKForUser(wak: CryptoKey, publicKey: CryptoKey): Promise<string> {
    const raw = await window.crypto.subtle.exportKey("raw", wak);
    const wrapped = await window.crypto.subtle.encrypt({ name: "RSA-OAEP" }, publicKey, raw);
    return arrayBufferToBase64(wrapped);
}

/** Unwraps WAK using the user's RSA-OAEP private key. */
export async function unwrapWAKForUser(wrappedWAK: string, privateKey: CryptoKey): Promise<CryptoKey> {
    const raw = await window.crypto.subtle.decrypt({ name: "RSA-OAEP" }, privateKey, base64ToArrayBuffer(wrappedWAK));
    return window.crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, true, ["encrypt", "decrypt"]);
}

/** Derives a 256-bit AES-GCM key from a PAT string (which already has 256-bit entropy) and wraps WAK. */
export async function wrapWAKForToken(wak: CryptoKey, rawToken: string): Promise<string> {
    const tokenBytes = new TextEncoder().encode(rawToken.trim());
    const hash = await window.crypto.subtle.digest("SHA-256", tokenBytes);
    const kek = await window.crypto.subtle.importKey("raw", hash, { name: "AES-GCM" }, false, ["encrypt"]);
    const rawWak = await window.crypto.subtle.exportKey("raw", wak);
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const ct = await window.crypto.subtle.encrypt({ name: "AES-GCM", iv }, kek, rawWak);
    return JSON.stringify({
        ct: arrayBufferToBase64(ct),
        iv: arrayBufferToBase64(iv.buffer),
    });
}

function parseAccessKeys(raw: AccessKeysMap | string | null | undefined): AccessKeysMap {
    if (!raw) return {};
    if (typeof raw === "string") {
        try {
            return JSON.parse(raw) as AccessKeysMap;
        } catch {
            return {};
        }
    }
    return raw;
}

/** Resolves effective AI access (inherit -> parent folder -> workspace default). */
export function resolveEffectiveAIAccess(
    item: SyncNoteItem,
    byId: Map<string, SyncNoteItem>,
    enabledWorkspaces: Set<string>,
): boolean {
    const own = item.metadata?.ai_access;
    if (own === "deny") return false;
    if (own === "allow") return true;

    let parentId = item.parent_id ?? null;
    const visited = new Set<string>([item.id]);
    while (parentId && !visited.has(parentId)) {
        visited.add(parentId);
        const parent = byId.get(parentId);
        if (!parent) break;
        const pMode = parent.metadata?.ai_access;
        if (pMode === "deny") return false;
        if (pMode === "allow") return true;
        parentId = parent.parent_id ?? null;
    }

    const ws = (item.safe || "main").trim() || "main";
    return enabledWorkspaces.has(ws);
}

/** Wraps an existing note's DEK with WAK without modifying the note's own V2 encryption. */
export async function wrapNoteDEKWithWAK(
    note: SyncNoteItem,
    userId: string,
    privateKey: CryptoKey,
    wak: CryptoKey,
): Promise<{ wrapped_key: string; pwd_iv?: string } | null> {
    if (isUnencryptedNote(note)) return null;
    if ((note.version ?? 1) < 2) return null;
    if (note.metadata?.has_custom_password) return null; // PIN-protected notes stay locked from AI
    const ak = parseAccessKeys(note.access_keys);
    const userEntry = ak[userId];
    if (!userEntry?.wrapped_key || userEntry.pwd_iv) return null;

    const rawDek = await unwrapDEKData(userEntry.wrapped_key, privateKey);
    const wrapped = await wrapDEKData(rawDek, wak);
    return { wrapped_key: wrapped.ciphertext, pwd_iv: wrapped.iv };
}

/** Enables AI access for a workspace: creates/loads WAK and attaches ai:<ws> access_keys to allowed notes. */
export async function enableWorkspaceAIAccess(
    workspace: string,
    userId: string,
    publicKey: CryptoKey,
    privateKey: CryptoKey,
    items: SyncNoteItem[],
    existingKey?: AIWorkspaceKeyRecord,
): Promise<{ wak: CryptoKey; synced: number }> {
    const wak = existingKey ? await unwrapWAKForUser(existingKey.wrapped_wak, privateKey) : await generateWAK();
    if (!existingKey) {
        const wrappedForUser = await wrapWAKForUser(wak, publicKey);
        const res = await apiFetch(`/api/v1/ai/workspace-keys/${encodeURIComponent(workspace)}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ wrapped_wak: wrappedForUser, key_version: 1 }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
    }

    const byId = new Map(items.map((i) => [i.id, i]));
    const enabledSet = new Set([workspace]);
    const keySlot = `ai:${workspace}`;
    let synced = 0;

    for (const item of items) {
        if (item.type !== "note") continue;
        if (isUnencryptedNote(item)) continue;
        const ws = (item.safe || "main").trim() || "main";
        if (ws !== workspace) continue;
        const allowed = resolveEffectiveAIAccess(item, byId, enabledSet);
        const ak = parseAccessKeys(item.access_keys);
        const alreadyHas = Boolean(ak[keySlot]);

        if (allowed && !alreadyHas) {
            const wrapped = await wrapNoteDEKWithWAK(item, userId, privateKey, wak);
            if (wrapped) {
                await apiFetch(`/api/v1/ai/notes/${encodeURIComponent(item.id)}/ai-access`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ ai_access: item.metadata?.ai_access ?? "inherit", key_slot: keySlot, wrapped_dek: wrapped }),
                });
                synced += 1;
            }
        } else if (!allowed && alreadyHas) {
            await apiFetch(`/api/v1/ai/notes/${encodeURIComponent(item.id)}/ai-access`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ai_access: "deny", remove_ai_key: true }),
            });
            synced += 1;
        }
    }
    return { wak, synced };
}

/** Disables AI access for a workspace and strips ai:* keys from its notes. */
export async function disableWorkspaceAIAccess(workspace: string, items: SyncNoteItem[]): Promise<void> {
    await apiFetch(`/api/v1/ai/workspace-keys/${encodeURIComponent(workspace)}`, { method: "DELETE" });
    const keySlot = `ai:${workspace}`;
    for (const item of items) {
        if (item.type !== "note") continue;
        const ak = parseAccessKeys(item.access_keys);
        if (ak[keySlot]) {
            await apiFetch(`/api/v1/ai/notes/${encodeURIComponent(item.id)}/ai-access`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ remove_ai_key: true }),
            });
        }
    }
}

/** Syncs the ai:<workspace> WAK wrapping for a single note after creation or workspace move. */
export async function syncNoteAIKey(
    note: SyncNoteItem,
    allItems: SyncNoteItem[],
    userId: string,
    privateKey: CryptoKey,
): Promise<AccessKeysMap | null> {
    if (note.type && note.type !== "note") return null;
    if (isUnencryptedNote(note)) return null;

    const res = await apiFetch("/api/v1/ai/workspace-keys");
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as { keys?: AIWorkspaceKeyRecord[] } | null;
    const keys = data?.keys ?? [];
    const byWs = new Map(keys.map((k) => [k.workspace, k]));
    const enabledSet = new Set(keys.map((k) => k.workspace));
    const byId = new Map(allItems.map((i) => [i.id, i]));

    const ws = (note.safe || "main").trim() || "main";
    const keySlot = `ai:${ws}`;
    const ak = { ...parseAccessKeys(note.access_keys) };
    const allowed = resolveEffectiveAIAccess(note, byId, enabledSet);
    const wsKey = byWs.get(ws);

    if (allowed && wsKey && !ak[keySlot]) {
        const wak = await unwrapWAKForUser(wsKey.wrapped_wak, privateKey);
        const wrapped = await wrapNoteDEKWithWAK(note, userId, privateKey, wak);
        if (!wrapped) return null;
        const patchRes = await apiFetch(`/api/v1/ai/notes/${encodeURIComponent(note.id)}/ai-access`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ai_access: note.metadata?.ai_access ?? "inherit", key_slot: keySlot, wrapped_dek: wrapped }),
        });
        if (!patchRes.ok) return null;
        ak[keySlot] = wrapped;
        return ak;
    }

    const existingAiSlots = Object.keys(ak).filter((k) => k.startsWith("ai:"));
    if ((!allowed || !wsKey) && existingAiSlots.length > 0) {
        const patchRes = await apiFetch(`/api/v1/ai/notes/${encodeURIComponent(note.id)}/ai-access`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ai_access: note.metadata?.ai_access ?? "inherit", remove_ai_key: true }),
        });
        if (!patchRes.ok) return null;
        for (const slot of existingAiSlots) delete ak[slot];
        return ak;
    }

    return null;
}

/** Binds an API token to all currently enabled AI workspaces by wrapping each WAK for that token. */
export async function bindTokenToAIWorkspaces(
    tokenId: string,
    rawToken: string,
    privateKey: CryptoKey,
    workspaceKeys: AIWorkspaceKeyRecord[],
): Promise<number> {
    if (workspaceKeys.length === 0) return 0;
    const payload: Array<{ workspace: string; wrapped_wak: string }> = [];
    for (const rec of workspaceKeys) {
        const wak = await unwrapWAKForUser(rec.wrapped_wak, privateKey);
        const wrappedForToken = await wrapWAKForToken(wak, rawToken);
        payload.push({ workspace: rec.workspace, wrapped_wak: wrappedForToken });
    }
    const res = await apiFetch(`/api/v1/ai/workspace-keys/tokens/${encodeURIComponent(tokenId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keys: payload }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return payload.length;
}
