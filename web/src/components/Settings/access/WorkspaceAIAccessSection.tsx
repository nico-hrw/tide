import React, { useCallback, useEffect, useState } from "react";
import { Shield, ShieldCheck } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { apiFetch } from "@/lib/api";
import { useDataStore } from "@/store/useDataStore";
import {
    disableWorkspaceAIAccess,
    enableWorkspaceAIAccess,
    type AIWorkspaceKeyRecord,
    type SyncNoteItem,
} from "@/lib/aiWorkspaceCrypto";
import { SettingsCard, SettingsSection } from "../ui/SettingsLayout";
import { Button, Notice, StatusPill } from "../ui/Controls";

export function WorkspaceAIAccessSection({ onKeysChanged }: { onKeysChanged?: (keys: AIWorkspaceKeyRecord[]) => void }) {
    const { myId, publicKey, privateKey, availableSafes, notes } = useDataStore(
        useShallow((s) => ({
            myId: s.myId,
            publicKey: s.publicKey,
            privateKey: s.privateKey,
            availableSafes: s.availableSafes,
            notes: s.notes,
        })),
    );

    const [keys, setKeys] = useState<AIWorkspaceKeyRecord[]>([]);
    const [busyWs, setBusyWs] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const loadKeys = useCallback(async () => {
        try {
            const res = await apiFetch("/api/v1/ai/workspace-keys");
            if (!res.ok) return;
            const data: { keys?: AIWorkspaceKeyRecord[] } = await res.json();
            const list = Array.isArray(data.keys) ? data.keys : [];
            setKeys(list);
            onKeysChanged?.(list);
        } catch {
            // ignore
        }
    }, [onKeysChanged]);

    useEffect(() => {
        void loadKeys();
    }, [loadKeys]);

    const enabledMap = new Map(keys.map((k) => [k.workspace, k]));
    const workspaces = availableSafes.length > 0 ? availableSafes : ["main"];

    const toggleWorkspace = async (ws: string) => {
        if (busyWs) return;
        setError(null);
        if (!myId || !publicKey || !privateKey) {
            setError("Bitte entsperre zuerst deinen Tresor/Account, um KI-Schlüssel zu verwalten.");
            return;
        }
        setBusyWs(ws);
        try {
            const existing = enabledMap.get(ws);
            const items = notes as unknown as SyncNoteItem[];
            if (existing) {
                await disableWorkspaceAIAccess(ws, items);
            } else {
                await enableWorkspaceAIAccess(ws, myId, publicKey, privateKey, items);
            }
            await loadKeys();
            await useDataStore.getState().fetchDirectory(null, true);
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setBusyWs(null);
        }
    };

    return (
        <SettingsSection
            title="KI-Lesefreigabe pro Workspace"
            hint="Erlaubt autorisierten Tokens, Notizen in diesem Workspace über einen eigenen Workspace-AI-Key zu lesen, ohne die reguläre V2-Verschlüsselung zu verändern."
        >
            {error && (
                <div className="mb-3">
                    <Notice tone="error">{error}</Notice>
                </div>
            )}
            <SettingsCard>
                {workspaces.map((ws) => {
                    const enabled = enabledMap.has(ws);
                    const isBusy = busyWs === ws;
                    return (
                        <div key={ws} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                            <div className="flex items-center gap-2.5">
                                {enabled ? (
                                    <ShieldCheck className="h-4 w-4 text-emerald-500" />
                                ) : (
                                    <Shield className="h-4 w-4 text-t2-ink-3" />
                                )}
                                <span className="font-medium text-t2-ink">{ws === "main" ? "Standard (main)" : ws}</span>
                                <StatusPill tone={enabled ? "on" : "off"}>{enabled ? "KI-Zugriff aktiv" : "Geschützt"}</StatusPill>
                            </div>
                            <Button
                                variant={enabled ? "ghost" : "primary"}
                                disabled={busyWs !== null}
                                onClick={() => void toggleWorkspace(ws)}
                            >
                                {isBusy ? "Synchronisiere…" : enabled ? "Sperren" : "Für KI freigeben"}
                            </Button>
                        </div>
                    );
                })}
            </SettingsCard>
        </SettingsSection>
    );
}
