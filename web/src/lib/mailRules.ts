import type { MailExpr, MailField, MailMatch, MailRuleActions } from './mailApi';

/** Helpers for the rule builder: labels, empty trees, a plain-language summary and a client-side check. */

export const FIELD_LABELS: Record<MailField, string> = {
    from: 'Absender (Name oder Adresse)',
    from_name: 'Absendername',
    from_address: 'Absenderadresse',
    to: 'Empfänger',
    subject: 'Betreff',
    body: 'Inhalt',
    any: 'Irgendwo in der Mail',
    folder: 'Ordner',
    account: 'Postfach',
    has_attachment: 'Hat Anhang',
    is_read: 'Ist gelesen',
    is_starred: 'Ist markiert',
};

/** Reihenfolge im Auswahlmenü. */
export const FIELD_ORDER: MailField[] = ['from', 'from_name', 'from_address', 'to', 'subject', 'body', 'any', 'has_attachment', 'is_read', 'is_starred', 'folder'];

export const MATCH_LABELS: Record<MailMatch, string> = {
    contains: 'enthält',
    equals: 'ist genau',
    starts_with: 'beginnt mit',
    ends_with: 'endet mit',
    regex: 'passt auf Regex',
};

export const GROUP_LABELS = { and: 'UND', or: 'ODER', xor: 'ENTWEDER … ODER' } as const;

export const isBoolField = (f: MailField | undefined): boolean => f === 'has_attachment' || f === 'is_read' || f === 'is_starred';

export function newCondition(): MailExpr {
    return { op: 'match', field: 'from', match: 'contains', value: '' };
}

/** Neue Regel: eine UND-Gruppe mit einer leeren Bedingung. */
export function emptyExpr(): MailExpr {
    return { op: 'and', children: [newCondition()] };
}

function quote(v: string): string {
    return `„${v}“`;
}

function describeLeaf(e: MailExpr): string {
    const field = e.field ?? 'any';
    if (isBoolField(field)) {
        const yes = (e.value ?? '').toLowerCase() === 'true';
        const text = { has_attachment: ['hat einen Anhang', 'hat keinen Anhang'], is_read: ['ist gelesen', 'ist ungelesen'], is_starred: ['ist markiert', 'ist nicht markiert'] }[field as 'has_attachment' | 'is_read' | 'is_starred'];
        return text[yes ? 0 : 1];
    }
    const label = FIELD_LABELS[field].replace(/ \(.*\)$/, '');
    const match = e.match ?? 'contains';
    const value = match === 'regex' ? `/${e.value ?? ''}/` : quote(e.value ?? '');
    return `${label} ${MATCH_LABELS[match]} ${value}`;
}

/** Klartext der Bedingung, z. B. „(Absender enthält „schmidt“ UND Betreff enthält „klausur“) ODER NICHT Inhalt enthält „newsletter““. */
export function describeExpr(e: MailExpr, nested = false): string {
    if (e.op === 'match') return describeLeaf(e);
    const kids = e.children ?? [];
    if (e.op === 'not') {
        const inner = kids[0];
        if (!inner) return 'NICHT …';
        const text = describeExpr(inner, true);
        // Gruppen mit mehreren Einträgen bringen ihre Klammer schon mit (nested = true).
        return `NICHT ${text}`;
    }
    const sep = ` ${e.op === 'xor' ? 'ENTWEDER-ODER' : e.op.toUpperCase().replace('AND', 'UND').replace('OR', 'ODER')} `;
    const joined = kids.map((k) => describeExpr(k, true)).join(sep);
    return nested && kids.length > 1 ? `(${joined})` : joined;
}

/** Prüft den Baum, bevor er gesendet wird. Gibt eine Meldung oder null zurück. */
export function checkExpr(e: MailExpr, depth = 1): string | null {
    if (depth > 6) return 'Die Gruppen sind zu tief verschachtelt (höchstens 6 Ebenen).';
    if (e.op === 'match') {
        const field = e.field ?? 'any';
        if (isBoolField(field)) return null;
        if (!(e.value ?? '').trim()) return 'Eine Bedingung hat noch keinen Suchbegriff.';
        if (e.match === 'regex') {
            try {
                new RegExp(e.value ?? '');
            } catch {
                return `Ungültiger regulärer Ausdruck: /${e.value}/`;
            }
        }
        return null;
    }
    const kids = e.children ?? [];
    if (e.op === 'not') return kids.length === 1 ? checkExpr(kids[0], depth + 1) : 'NICHT braucht genau eine Bedingung oder Gruppe.';
    if (kids.length === 0) return 'Eine Gruppe ist leer.';
    if (e.op === 'xor' && kids.length < 2) return 'ENTWEDER … ODER braucht mindestens zwei Einträge.';
    for (const k of kids) {
        const msg = checkExpr(k, depth + 1);
        if (msg) return msg;
    }
    return null;
}

export const HIGHLIGHT_CHOICES: { label: string; hours?: number; untilRead?: boolean }[] = [
    { label: '1 Stunde', hours: 1 },
    { label: '6 Stunden', hours: 6 },
    { label: '24 Stunden', hours: 24 },
    { label: '3 Tage', hours: 72 },
    { label: '7 Tage', hours: 168 },
    { label: 'Bis gelesen', untilRead: true },
];

/** „in den Spam-Ordner, 24 h hervorgehoben, Benachrichtigung, im Aktivitäts-Feed“ */
export function describeActions(a: MailRuleActions): string {
    const parts: string[] = [];
    if (a.move_to_folder) parts.push(a.move_to_folder === '@spam' ? 'in den Spam-Ordner verschieben' : `in „${a.move_to_folder}“ verschieben`);
    if (a.mark_read) parts.push('als gelesen markieren');
    if (a.star) parts.push('markieren');
    if (a.highlight) {
        const h = HIGHLIGHT_CHOICES.find((c) => (a.highlight?.until_read ? c.untilRead : c.hours === a.highlight?.hours));
        parts.push(`hervorheben (${h?.label.toLowerCase() ?? `${a.highlight.hours ?? 0} h`})`);
    }
    if (a.notify) parts.push('Benachrichtigung senden');
    if (a.show_in_feed) parts.push('im Aktivitäts-Feed zeigen');
    return parts.join(', ');
}

/** Hintergrund für hervorgehobene Mails (Farbe mit etwa 15 % Deckkraft). */
export function highlightBackground(color: string | undefined): string | undefined {
    return color && /^#[0-9a-fA-F]{6}$/.test(color) ? `${color}26` : undefined;
}
