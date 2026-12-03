'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Trash2, X } from 'lucide-react';
import DT from '@/lib/designTokens';
import {
    createMailAccount,
    deleteMailAccount,
    testMailConnection,
    updateMailAccount,
    type MailAccount,
} from '@/lib/mailApi';

interface MailAccountModalProps {
    open: boolean;
    account: MailAccount | null;
    onClose: () => void;
    onSaved: () => void;
}

const PROVIDER_PRESETS = [
    { id: 'custom', label: 'Eigener IMAP', host: '', port: 993, tls: true },
    { id: 'gmail', label: 'Gmail (App-Passwort)', host: 'imap.gmail.com', port: 993, tls: true },
    { id: 'icloud', label: 'iCloud', host: 'imap.mail.me.com', port: 993, tls: true },
    { id: 'gmx', label: 'GMX', host: 'imap.gmx.net', port: 993, tls: true },
    { id: 'webde', label: 'Web.de', host: 'imap.web.de', port: 993, tls: true },
    { id: 'fastmail', label: 'Fastmail', host: 'imap.fastmail.com', port: 993, tls: true },
] as const;

const COLOR_SWATCHES = ['#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#EC4899', '#06B6D4', '#6B7280'];

export default function MailAccountModal({ open, account, onClose, onSaved }: MailAccountModalProps) {
    const [label, setLabel] = useState('');
    const [email, setEmail] = useState('');
    const [color, setColor] = useState(COLOR_SWATCHES[0]);
    const [imapHost, setImapHost] = useState('');
    const [imapPort, setImapPort] = useState(993);
    const [imapTls, setImapTls] = useState(true);
    const [imapUsername, setImapUsername] = useState('');
    const [password, setPassword] = useState('');
    const [syncEnabled, setSyncEnabled] = useState(true);
    const [loadImages, setLoadImages] = useState(false);

    const [testing, setTesting] = useState(false);
    const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!open) return;
        if (account) {
            setLabel(account.label);
            setEmail(account.email);
            setColor(account.color || COLOR_SWATCHES[0]);
            setImapHost(account.imap_host);
            setImapPort(account.imap_port);
            setImapTls(account.imap_tls);
            setImapUsername(account.imap_username);
            setPassword('');
            setSyncEnabled(account.sync_enabled);
            setLoadImages(account.load_remote_images);
        } else {
            setLabel('');
            setEmail('');
            setColor(COLOR_SWATCHES[0]);
            setImapHost('');
            setImapPort(993);
            setImapTls(true);
            setImapUsername('');
            setPassword('');
            setSyncEnabled(true);
            setLoadImages(false);
        }
        setTestResult(null);
        setError(null);
    }, [open, account]);

    if (!open) return null;

    const applyPreset = (presetId: string) => {
        const p = PROVIDER_PRESETS.find((item) => item.id === presetId);
        if (!p || p.id === 'custom') return;
        setImapHost(p.host);
        setImapPort(p.port);
        setImapTls(p.tls);
    };

    const handleTest = async () => {
        setTesting(true);
        setTestResult(null);
        try {
            const res = await testMailConnection({
                imap_host: imapHost.trim(),
                imap_port: Number(imapPort) || 993,
                imap_tls: imapTls,
                imap_username: imapUsername.trim() || email.trim(),
                password,
            });
            setTestResult({
                ok: res.ok,
                message: res.ok ? 'Verbindung erfolgreich' : res.error || 'Verbindung fehlgeschlagen',
            });
        } catch (err) {
            setTestResult({
                ok: false,
                message: err instanceof Error ? err.message : 'Verbindung fehlgeschlagen',
            });
        } finally {
            setTesting(false);
        }
    };

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        setSaving(true);
        setError(null);
        try {
            const username = imapUsername.trim() || email.trim();
            if (account) {
                // The saved password is only ever sent to the server it was entered for.
                const serverChanged =
                    imapHost.trim().toLowerCase() !== account.imap_host.toLowerCase() ||
                    (Number(imapPort) || 993) !== account.imap_port ||
                    imapTls !== account.imap_tls ||
                    username !== account.imap_username;
                if (serverChanged && !password) {
                    setError('Bitte gib das Passwort erneut ein, wenn du Server, Port oder Benutzernamen änderst.');
                    setSaving(false);
                    return;
                }
                await updateMailAccount(account.id, {
                    label: label.trim(),
                    email: email.trim(),
                    color,
                    imap_host: imapHost.trim(),
                    imap_port: Number(imapPort) || 993,
                    imap_tls: imapTls,
                    imap_username: username,
                    ...(password ? { password } : {}),
                    sync_enabled: syncEnabled,
                    load_remote_images: loadImages,
                });
            } else {
                await createMailAccount({
                    label: label.trim(),
                    email: email.trim(),
                    color,
                    imap_host: imapHost.trim(),
                    imap_port: Number(imapPort) || 993,
                    imap_tls: imapTls,
                    imap_username: username,
                    password,
                    sync_enabled: syncEnabled,
                    load_remote_images: loadImages,
                });
            }
            onSaved();
            onClose();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen');
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async () => {
        if (!account) return;
        setSaving(true);
        setError(null);
        try {
            await deleteMailAccount(account.id);
            onSaved();
            onClose();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[900] flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
            <div
                className="w-full max-w-lg border border-t2-line bg-t2-surface p-6 text-t2-ink shadow-xl"
                style={{ borderRadius: DT.modal.radius }}
            >
                <div className="mb-4 flex items-center justify-between">
                    <h2 className="text-base font-semibold">
                        {account ? 'Postfach bearbeiten' : 'Postfach verbinden (IMAP)'}
                    </h2>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg p-1.5 text-t2-ink-3 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                        aria-label="Schließen"
                    >
                        <X size={16} />
                    </button>
                </div>

                <form onSubmit={handleSave} className="space-y-3.5 text-sm">
                    {!account && (
                        <div>
                            <label className="mb-1 block text-xs font-medium text-t2-ink-2">Anbieter-Vorlage</label>
                            <div className="flex flex-wrap gap-1.5">
                                {PROVIDER_PRESETS.map((p) => (
                                    <button
                                        key={p.id}
                                        type="button"
                                        onClick={() => applyPreset(p.id)}
                                        className="rounded-lg border border-t2-line bg-t2-sub px-2.5 py-1 text-xs text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                                    >
                                        {p.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="mb-1 block text-xs font-medium text-t2-ink-2">Bezeichnung</label>
                            <input
                                type="text"
                                required
                                value={label}
                                onChange={(e) => setLabel(e.target.value)}
                                placeholder="z. B. Uni, Privat"
                                className="w-full rounded-lg border border-t2-line bg-t2-sub px-3 py-1.5 text-sm text-t2-ink outline-none focus:border-t2-ink-3"
                            />
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-medium text-t2-ink-2">E-Mail-Adresse</label>
                            <input
                                type="email"
                                required
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder="name@example.com"
                                className="w-full rounded-lg border border-t2-line bg-t2-sub px-3 py-1.5 text-sm text-t2-ink outline-none focus:border-t2-ink-3"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="mb-1 block text-xs font-medium text-t2-ink-2">Farbe</label>
                        <div className="flex items-center gap-2">
                            {COLOR_SWATCHES.map((swatch) => (
                                <button
                                    key={swatch}
                                    type="button"
                                    onClick={() => setColor(swatch)}
                                    className={`h-6 w-6 rounded-full border-2 transition-transform cursor-pointer ${
                                        color === swatch ? 'scale-110 border-t2-ink' : 'border-transparent'
                                    }`}
                                    style={{ backgroundColor: swatch }}
                                    aria-label={`Farbe ${swatch}`}
                                />
                            ))}
                        </div>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                        <div className="col-span-2">
                            <label className="mb-1 block text-xs font-medium text-t2-ink-2">IMAP-Host</label>
                            <input
                                type="text"
                                required
                                value={imapHost}
                                onChange={(e) => setImapHost(e.target.value)}
                                placeholder="imap.example.com"
                                className="w-full rounded-lg border border-t2-line bg-t2-sub px-3 py-1.5 text-sm text-t2-ink outline-none focus:border-t2-ink-3"
                            />
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-medium text-t2-ink-2">Port</label>
                            <input
                                type="number"
                                required
                                value={imapPort}
                                onChange={(e) => setImapPort(Number(e.target.value))}
                                className="w-full rounded-lg border border-t2-line bg-t2-sub px-3 py-1.5 text-sm text-t2-ink outline-none focus:border-t2-ink-3"
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="mb-1 block text-xs font-medium text-t2-ink-2">Benutzername</label>
                            <input
                                type="text"
                                value={imapUsername}
                                onChange={(e) => setImapUsername(e.target.value)}
                                placeholder={email || 'wie E-Mail'}
                                className="w-full rounded-lg border border-t2-line bg-t2-sub px-3 py-1.5 text-sm text-t2-ink outline-none focus:border-t2-ink-3"
                            />
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-medium text-t2-ink-2">
                                {account ? 'Passwort (nötig, wenn Server oder Benutzername geändert werden)' : 'Passwort / App-Passwort'}
                            </label>
                            <input
                                type="password"
                                required={!account}
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="••••••••"
                                className="w-full rounded-lg border border-t2-line bg-t2-sub px-3 py-1.5 text-sm text-t2-ink outline-none focus:border-t2-ink-3"
                            />
                        </div>
                    </div>

                    <div className="flex items-center gap-6 pt-1 text-xs text-t2-ink-2">
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input type="checkbox" checked={imapTls} onChange={(e) => setImapTls(e.target.checked)} />
                            SSL / TLS (aus = STARTTLS)
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input type="checkbox" checked={syncEnabled} onChange={(e) => setSyncEnabled(e.target.checked)} />
                            Automatisch synchronisieren
                        </label>
                    </div>
                    <label className="flex items-start gap-2 text-xs text-t2-ink-2 cursor-pointer">
                        <input type="checkbox" className="mt-0.5" checked={loadImages} onChange={(e) => setLoadImages(e.target.checked)} />
                        <span>
                            Bilder aus dem Internet automatisch laden
                            <span className="block text-t2-ink-3">Aus: Bilder werden blockiert, damit Absender nicht sehen, dass du die Mail gelesen hast. Einzelne Mails kannst du trotzdem öffnen.</span>
                        </span>
                    </label>

                    {testResult && (
                        <div className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs ${testResult.ok ? 'bg-emerald-500/15 text-emerald-600' : 'bg-red-500/15 text-red-500'}`}>
                            {testResult.ok && <CheckCircle2 size={14} />}
                            <span>{testResult.message}</span>
                        </div>
                    )}

                    {error && <div className="rounded-lg bg-red-500/15 px-3 py-2 text-xs text-red-500">{error}</div>}

                    <div className="flex items-center justify-between pt-2">
                        <div className="flex items-center gap-2">
                            {account && (
                                <button
                                    type="button"
                                    onClick={handleDelete}
                                    disabled={saving}
                                    className="flex items-center gap-1 rounded-lg border border-red-500/30 px-3 py-1.5 text-xs font-medium text-red-500 hover:bg-red-500/10 cursor-pointer"
                                >
                                    <Trash2 size={13} /> Entfernen
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={handleTest}
                                disabled={testing || !imapHost || (!password && !account)}
                                className="flex items-center gap-1.5 rounded-lg border border-t2-line bg-t2-sub px-3 py-1.5 text-xs font-medium text-t2-ink hover:bg-t2-hover disabled:opacity-50 cursor-pointer"
                            >
                                {testing && <Loader2 size={13} className="animate-spin" />}
                                Verbindung testen
                            </button>
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={onClose}
                                className="rounded-lg px-3 py-1.5 text-xs font-medium text-t2-ink-2 hover:bg-t2-hover cursor-pointer"
                            >
                                Abbrechen
                            </button>
                            <button
                                type="submit"
                                disabled={saving}
                                className="flex items-center gap-1.5 rounded-lg bg-t2-ink px-4 py-1.5 text-xs font-medium text-t2-surface hover:opacity-90 disabled:opacity-50 cursor-pointer"
                            >
                                {saving && <Loader2 size={13} className="animate-spin" />}
                                Speichern
                            </button>
                        </div>
                    </div>
                </form>
            </div>
        </div>
    );
}
