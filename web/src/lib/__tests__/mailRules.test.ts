import { describe, expect, it } from 'vitest';
import { checkExpr, describeActions, describeExpr, emptyExpr, highlightBackground } from '@/lib/mailRules';
import { buildMailSrcDoc, hasRemoteImages, initials, proxyRemoteImages, sanitizeMailHtml, splitTextLinks } from '@/lib/mailHtml';
import type { MailExpr } from '@/lib/mailApi';
import { parseTideMailHref, requestOpenMail, takePendingMail } from '@/lib/mailOpenRequest';

const leaf = (field: MailExpr['field'], match: MailExpr['match'], value: string): MailExpr => ({ op: 'match', field, match, value });

describe('describeExpr', () => {
    it('reads like the rule was written: WENN (x UND y) ODER NICHT z', () => {
        const e: MailExpr = {
            op: 'or',
            children: [
                { op: 'and', children: [leaf('from', 'contains', 'schmidt'), leaf('subject', 'regex', 'klausur|prüfung')] },
                { op: 'not', children: [leaf('body', 'contains', 'newsletter')] },
            ],
        };
        expect(describeExpr(e)).toBe('(Absender enthält „schmidt“ UND Betreff passt auf Regex /klausur|prüfung/) ODER NICHT Inhalt enthält „newsletter“');
    });
    it('describes XOR, negated groups and yes/no fields', () => {
        expect(describeExpr({ op: 'xor', children: [leaf('subject', 'contains', 'a'), leaf('has_attachment', 'equals', 'true')] }))
            .toBe('Betreff enthält „a“ ENTWEDER-ODER hat einen Anhang');
        expect(describeExpr({ op: 'not', children: [{ op: 'or', children: [leaf('to', 'equals', 'x'), leaf('is_read', 'equals', 'false')] }] }))
            .toBe('NICHT (Empfänger ist genau „x“ ODER ist ungelesen)');
    });
    it('starts as one empty AND group', () => {
        expect(emptyExpr()).toEqual({ op: 'and', children: [{ op: 'match', field: 'from', match: 'contains', value: '' }] });
    });
});

describe('checkExpr', () => {
    it('accepts a good tree', () => {
        expect(checkExpr({ op: 'and', children: [leaf('subject', 'contains', 'x'), leaf('is_read', 'equals', 'false')] })).toBeNull();
    });
    it('finds the problems the server would refuse', () => {
        expect(checkExpr(emptyExpr())).toMatch(/Suchbegriff/);
        expect(checkExpr(leaf('subject', 'regex', '([a-z'))).toMatch(/regul/);
        expect(checkExpr({ op: 'or', children: [] })).toMatch(/leer/);
        expect(checkExpr({ op: 'xor', children: [leaf('subject', 'contains', 'x')] })).toMatch(/zwei/);
        expect(checkExpr({ op: 'not', children: [] })).toMatch(/genau eine/);
        let deep: MailExpr = leaf('subject', 'contains', 'x');
        for (let i = 0; i < 6; i++) deep = { op: 'not', children: [deep] };
        expect(checkExpr(deep)).toMatch(/tief/);
    });
});

describe('describeActions and highlight', () => {
    it('lists the actions in plain words', () => {
        expect(describeActions({ move_to_folder: '@spam', highlight: { color: '#FACC15', hours: 24 }, notify: true, show_in_feed: true }))
            .toBe('in den Spam-Ordner verschieben, hervorheben (24 stunden), Benachrichtigung senden, im Aktivitäts-Feed zeigen');
        expect(describeActions({ move_to_folder: 'Uni', star: true, highlight: { color: '#FACC15', until_read: true } }))
            .toBe('in „Uni“ verschieben, markieren, hervorheben (bis gelesen)');
    });
    it('turns a hex colour into a soft background and ignores anything else', () => {
        expect(highlightBackground('#FACC15')).toBe('#FACC1526');
        expect(highlightBackground('red')).toBeUndefined();
        expect(highlightBackground(undefined)).toBeUndefined();
    });
});

describe('mail html', () => {
    it('detects remote images and styles but not inline ones', () => {
        expect(hasRemoteImages('<p>Hi</p><img src="https://track.example/p.gif">')).toBe(true);
        expect(hasRemoteImages('<img src=//cdn.example/a.png>')).toBe(true);
        expect(hasRemoteImages('<div style="background:url(https://x.example/a.png)">')).toBe(true);
        expect(hasRemoteImages('<img src="data:image/png;base64,AAAA">')).toBe(false);
        expect(hasRemoteImages('<p>kein Bild</p>')).toBe(false);
    });
    it('blocks remote images by default and allows them only after opt-in', () => {
        expect(buildMailSrcDoc('<p>x</p>', false)).toContain("img-src data:;");
        expect(buildMailSrcDoc('<p>x</p>', true, 'https://hrw.rocks')).toContain('img-src data: https://hrw.rocks/api/v1/mail/image;');
        // Without opt-in the remote address stays untouched (and the policy blocks it).
        expect(buildMailSrcDoc('<img src="https://t.example/p.gif">', false)).toContain('src="https://t.example/p.gif"');
        const doc = buildMailSrcDoc('<p>x</p>', false);
        expect(doc).toContain("default-src 'none'");
        expect(doc).toContain('<base target="_blank">');
    });
    it('sends opted-in images through the proxy and drops srcset', () => {
        const out = proxyRemoteImages('<img alt="a" src="https://cdn.example/a.png?x=1&amp;y=2" srcset="https://cdn.example/a2.png 2x"><img src=\'//cdn.example/b.png\'><img src="data:image/png;base64,AAAA">');
        expect(out).toContain('src="/api/v1/mail/image?u=https%3A%2F%2Fcdn.example%2Fa.png%3Fx%3D1%26y%3D2"');
        expect(out).toContain("src='/api/v1/mail/image?u=https%3A%2F%2Fcdn.example%2Fb.png'");
        expect(out).toContain('src="data:image/png;base64,AAAA"');
        expect(out).not.toContain('srcset');
        expect(out).not.toContain('cdn.example/a2.png');
    });
    it('drops image sources that are not proxied web images, so mail cannot make Tide fetch its own URLs', () => {
        const out = proxyRemoteImages('<img src="/api/v1/todos"><img src="https://a.example/x.png"><img src="data:image/png;base64,AAAA"><img src="javascript:alert(1)"><img>');
        expect(out).not.toContain('/api/v1/todos');
        expect(out).not.toContain('javascript:');
        expect(out).toContain('src="/api/v1/mail/image?u=https%3A%2F%2Fa.example%2Fx.png"');
        expect(out).toContain('data:image/png;base64,AAAA');
    });
    it('removes elements that could navigate or load on their own', () => {
        const dirty = '<meta http-equiv="refresh" content="0;url=https://track.example/r"><base href="https://evil.example/"><link rel="stylesheet" href="https://evil.example/a.css"><iframe src="https://evil.example"></iframe><form action="https://evil.example"><input></form><script>alert(1)</script><p onclick="x()">Hallo <a href="javascript:alert(1)">Link</a> <a href="https://ok.example">ok</a></p>';
        const out = sanitizeMailHtml(dirty);
        for (const bad of ['<meta', '<base', '<link', '<iframe', '<form', '<script', 'onclick', 'javascript:']) expect(out).not.toContain(bad);
        expect(out).toContain('Hallo');
        expect(out).toContain('href="https://ok.example"');
        expect(buildMailSrcDoc(dirty, false)).not.toContain('refresh');
    });
    it('makes only http(s) links clickable in plain text', () => {
        expect(splitTextLinks('Siehe https://a.example/x, danke')).toEqual([
            { text: 'Siehe ' }, { text: 'https://a.example/x,', href: 'https://a.example/x,' }, { text: ' danke' },
        ]);
        expect(splitTextLinks('javascript:alert(1)')).toEqual([{ text: 'javascript:alert(1)' }]);
    });
    it('builds initials', () => {
        expect(initials('Prof. Schmidt')).toBe('PS');
        expect(initials('nico@x.de')).toBe('NX');
        expect(initials('')).toBe('?');
    });
});

describe('time span condition', () => {
    it('is described in plain language', () => {
        expect(describeExpr(leaf('received', 'within_days', '7'))).toBe('Empfangen in den letzten 7 Tagen');
        expect(describeExpr(leaf('received', 'within_days', '1'))).toBe('Empfangen in den letzten 1 Tag');
        expect(describeExpr(leaf('received', 'older_than_days', '30'))).toBe('Empfangen vor mehr als 30 Tagen');
        expect(describeExpr(leaf('received', 'after', '2026-11-01'))).toBe('Empfangen ab dem 01.11.2026');
        expect(describeExpr(leaf('received', 'between', '2026-11-01..2026-11-30'))).toBe('Empfangen zwischen 01.11.2026 und 30.11.2026');
    });
    it('is checked before sending', () => {
        expect(checkExpr(leaf('received', 'within_days', '7'))).toBeNull();
        expect(checkExpr(leaf('received', 'within_days', '0'))).toMatch(/Tage/);
        expect(checkExpr(leaf('received', 'within_days', 'abc'))).toMatch(/Tage/);
        expect(checkExpr(leaf('received', 'after', ''))).toMatch(/Datum/);
        expect(checkExpr(leaf('received', 'between', '2026-11-30..2026-11-01'))).toMatch(/Ende/);
        expect(checkExpr(leaf('received', 'between', '2026-11-01..2026-11-30'))).toBeNull();
    });
    it('can be combined with text conditions', () => {
        const e: MailExpr = { op: 'and', children: [leaf('subject', 'contains', 'klausur'), leaf('received', 'within_days', '14')] };
        expect(describeExpr(e)).toBe('Betreff enthält „klausur“ UND Empfangen in den letzten 14 Tagen');
        expect(checkExpr(e)).toBeNull();
    });
});

describe('notes action', () => {
    it('shows up in the summary of a rule', () => {
        expect(describeActions({ save_to_notes: { safe: 'Uni', folder_id: 'f1' }, notify: true })).toBe('als Notiz ablegen, Benachrichtigung senden');
    });
});

describe('tide://mail links', () => {
    it('are recognised and nothing else is', () => {
        expect(parseTideMailHref('tide://mail/abc-123_X')).toBe('abc-123_X');
        expect(parseTideMailHref('tide://note/abc')).toBeNull();
        expect(parseTideMailHref('tide://mail/a/b')).toBeNull();
        expect(parseTideMailHref('https://tide://mail/abc')).toBeNull();
    });
    it('wait for the Mail tab until someone takes them', () => {
        requestOpenMail('m1');
        expect(takePendingMail()).toBe('m1');
        expect(takePendingMail()).toBeNull();
    });
});
