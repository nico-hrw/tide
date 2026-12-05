"use client";

import { useEffect, useRef, useState } from "react";
import { askConfirm, notifyError } from '@/lib/feedback';
import { Users, ShieldAlert, X } from "lucide-react";
import { ButtonDanger, LoadingIndicator, Popover } from "@/components/UI/overlay";
import { apiFetch } from "@/lib/api";
import Avatar from "@/components/Profile/Avatar";
import { ShareOriginLabel, useItemGroupIds } from "@/components/Share/ShareOriginLabel";

interface Share {
    file_id: string;
    user_id: string;
    status: string;
    permission: 'view' | 'edit' | 'share';
    username?: string;
    avatar_seed?: string;
    avatar_salt?: string;
    avatar_style?: string;
}

interface ShareManagementPanelProps {
    fileId: string;
    onClose: () => void;
    isOwner: boolean;
    myPermission?: string;
    onLeave?: () => void;
}

export default function ShareManagementPanel({ fileId, onClose, isOwner, myPermission, onLeave }: ShareManagementPanelProps) {
    const [shares, setShares] = useState<Share[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [revokingId, setRevokingId] = useState<string | null>(null);
    const groupIds = useItemGroupIds(fileId);
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const confirmingRef = useRef(false);

    useEffect(() => {
        loadShares();
    }, [fileId]);

    const loadShares = async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await apiFetch(`/api/v1/files/${fileId}/shares`, { offline: 'never' });
            if (res.ok) {
                const data = await res.json();
                setShares(data || []);
            } else {
                setError("Fehler beim Laden der Berechtigungen");
            }
        } catch (e) {
            console.error("Failed to load shares", e);
            setError("Netzwerkfehler");
        } finally {
            setLoading(false);
        }
    };

    const handleRevoke = async (userId: string) => {
        confirmingRef.current = true;
        const confirmed = await askConfirm({ title: 'Zugriff entfernen?', message: 'Der Nutzer kann die Notiz danach nicht mehr öffnen.', confirmLabel: 'Entfernen', tone: 'danger' });
        confirmingRef.current = false;
        if (!confirmed) return;
        setRevokingId(userId);
        try {
            const res = await apiFetch(`/api/v1/files/${fileId}/shares/${userId}`, {
                method: "DELETE",
                offline: 'never'
            });
            if (res.ok) {
                setShares(prev => prev.filter(s => s.user_id !== userId));
            } else {
                notifyError("Fehler beim Entfernen des Zugriffs");
            }
        } catch (e) {
            console.error(e);
            notifyError("Fehler beim Entfernen des Zugriffs");
        } finally {
            setRevokingId(null);
        }
    };

    const handleUpdatePermission = async (userId: string, newPermission: string) => {
        try {
            setShares(prev => prev.map(s => s.user_id === userId ? { ...s, permission: newPermission as any } : s));
            const res = await apiFetch(`/api/v1/files/${fileId}/shares/${userId}`, {
                method: "PATCH",
                offline: 'never',
                body: JSON.stringify({ permission: newPermission })
            });
            if (!res.ok) throw new Error();
        } catch (e) {
            console.error(e);
            notifyError("Fehler beim Aktualisieren der Berechtigung");
            loadShares(); // Revert
        }
    };

    // Same footprint and place as the former absolute panel (right 0 / top 12 of the relative header cell).
    const handleClose = () => {
        if (confirmingRef.current || revokingId !== null) return;
        onClose();
    };

    return (
        <>
            <span ref={setAnchor} aria-hidden className="pointer-events-none absolute right-0 top-[calc(3rem-8px)] h-0 w-88 max-w-[calc(100vw-2rem)]" />
            <Popover open onClose={handleClose} anchor={anchor} autoClose={false}>
        <div className="w-88 max-w-[calc(100vw-2rem)]">
            <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
                <div className="flex items-center gap-2 text-t2-ink font-semibold text-sm">
                    <Users size={16} className="text-t2-accent" />
                    <span>Geteilter Zugriff</span>
                </div>
                <button type="button" onClick={handleClose} aria-label="Schließen" className="p-1 rounded-full text-t2-ink-3 hover:bg-t2-hover hover:text-t2-ink-2 transition-colors">
                    <X size={16} />
                </button>
            </div>
            <div className="p-3 max-h-72 overflow-y-auto">
                {loading ? (
                    <div className="py-8 flex items-center justify-center text-t2-ink-3">
                        <LoadingIndicator size="md" />
                    </div>
                ) : error ? (
                    <div className="py-6 text-center text-xs text-t2-late font-medium">{error}</div>
                ) : !isOwner ? (
                    <div className="p-4 flex flex-col items-center justify-center text-center space-y-2.5">
                        <ShieldAlert size={32} className="text-t2-accent mb-1 opacity-80" />
                        <p className="text-xs text-t2-ink ">
                            Der Eigentümer hat dieses Dokument mit dir geteilt.
                        </p>
                        <div className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-medium bg-t2-sub text-t2-accent  ">
                            Deine Rolle: {myPermission === 'view' ? 'Lesezugriff' : myPermission === 'edit' ? 'Bearbeiter' : 'Vollzugriff'}
                        </div>
                        {onLeave && (
                            <ButtonDanger onClick={onLeave} className="mt-3 w-full">
                                Notiz verlassen
                            </ButtonDanger>
                        )}
                    </div>
                ) : shares.length === 0 ? (
                    <div className="py-6 text-center flex flex-col items-center justify-center text-t2-ink-3 gap-2">
                        <ShieldAlert size={28} className="opacity-40" />
                        <span className="text-xs">Noch mit niemandem geteilt.</span>
                    </div>
                ) : (
                    <div className="space-y-1.5">
                        {shares.map(share => (
                            <div 
                                key={share.user_id} 
                                className="flex items-center justify-between p-2.5 hover:bg-t2-sub  rounded-xl group transition-colors border border-transparent hover:border-t2-line-soft "
                            >
                                <div className="flex items-center gap-2.5 min-w-0 pr-2">
                                    <Avatar 
                                        seed={(share.avatar_seed || share.user_id) + (share.avatar_salt || '')} 
                                        style={share.avatar_style as any} 
                                        size={32} 
                                    />
                                    <div className="flex flex-col min-w-0">
                                        <span className="text-xs font-medium text-t2-ink  truncate">
                                            {share.username || 'Unbekannter Nutzer'}
                                        </span>
                                        <span className="text-[11px] text-t2-ink-3">
                                            {share.status === 'accepted' ? 'Akzeptiert' : 'Ausstehend'}
                                        </span>
                                        <span className="text-[11px] text-t2-ink-3">
                                            <ShareOriginLabel fileId={fileId} userId={share.user_id} groupIds={groupIds} />
                                        </span>
                                    </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                    <select
                                        value={share.permission}
                                        onChange={(e) => handleUpdatePermission(share.user_id, e.target.value)}
                                        className="text-[11px] bg-t2-hover  hover:bg-t2-stage  text-t2-ink  font-medium rounded-lg px-2 py-1 border-none focus:ring-1 focus:ring-t2-accent cursor-pointer transition-colors"
                                    >
                                        <option value="view">Lesen</option>
                                        <option value="edit">Bearbeiten</option>
                                        <option value="share">Vollzugriff</option>
                                    </select>
                                    <ButtonDanger
                                        onClick={() => handleRevoke(share.user_id)}
                                        busy={revokingId === share.user_id}
                                        disabled={revokingId !== null}
                                        title="Zugriff entfernen"
                                        className="shrink-0 !h-8 !px-3 text-xs"
                                    >
                                        Entfernen
                                    </ButtonDanger>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
            </Popover>
        </>
    );
}
