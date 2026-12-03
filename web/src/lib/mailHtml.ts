/**
 * Aufbereitung des HTML einer Mail für die Anzeige im abgeschotteten iframe (sandbox ohne Scripts).
 * Bilder von fremden Servern verraten dem Absender, dass und wann die Mail gelesen wurde. Darum sind sie
 * standardmäßig blockiert (Content-Security-Policy im Dokument) und nur nach Opt-in zugelassen.
 */

const REMOTE_IMAGE_RE = /<img\b[^>]*\bsrc\s*=\s*["']?\s*(?:https?:)?\/\//i;
const REMOTE_CSS_RE = /url\(\s*["']?\s*(?:https?:)?\/\//i;

export function hasRemoteImages(html: string): boolean {
    return REMOTE_IMAGE_RE.test(html) || REMOTE_CSS_RE.test(html) || /<img\b[^>]*\bbackground\s*=\s*["']?https?:/i.test(html);
}

const BASE_STYLE = `
html { color-scheme: light; }
body { margin: 0; padding: 4px 2px; font: 14px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif; color: #1f2937; word-wrap: break-word; overflow-wrap: anywhere; }
img { max-width: 100%; height: auto; }
a { color: #2563eb; }
table { max-width: 100%; }
pre, code { white-space: pre-wrap; font-size: 13px; }
blockquote { margin: 8px 0; padding-left: 12px; border-left: 3px solid #e5e7eb; color: #4b5563; }
`;

export const IMAGE_PROXY_PATH = '/api/v1/mail/image';

const IMG_SRC_RE = /(<img\b[^>]*?\bsrc\s*=\s*)(["'])\s*((?:https?:)?\/\/[^"']+?)\s*\2/gi;

const decodeAmp = (s: string) => s.replace(/&amp;/gi, '&');

/**
 * After the user allowed images, their addresses point to Tide's image proxy. The browser then only talks to
 * Tide (the app's Content-Security-Policy stays strict) and the sender never sees the reader's address.
 * srcset and CSS background images stay blocked.
 */
export function proxyRemoteImages(html: string): string {
    return html
        .replace(/\bsrcset\s*=\s*([\"'])[^\"']*\1/gi, '')
        .replace(IMG_SRC_RE, (_m, pre: string, quote: string, url: string) => {
            const abs = url.startsWith('//') ? `https:${url}` : url;
            return `${pre}${quote}${IMAGE_PROXY_PATH}?u=${encodeURIComponent(decodeAmp(abs))}${quote}`;
        });
}

export function buildMailSrcDoc(html: string, allowRemoteImages: boolean): string {
    // 'self' is Tide itself: the proxy above. Without opt-in only inline (data:) images are shown.
    const img = allowRemoteImages ? "data: 'self'" : 'data:';
    const csp = `default-src 'none'; img-src ${img}; style-src 'unsafe-inline'; font-src data:; media-src 'none'; frame-src 'none'`;
    const body = allowRemoteImages ? proxyRemoteImages(html) : html;
    return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>${BASE_STYLE}</style></head><body>${body}</body></html>`;
}

/** Reiner Text: Zeilenumbrüche bleiben, Links werden anklickbar gemacht (nur http/https). */
export function splitTextLinks(text: string): { text: string; href?: string }[] {
    const out: { text: string; href?: string }[] = [];
    const re = /https?:\/\/[^\s<>"')]+/g;
    let last = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
        if (m.index > last) out.push({ text: text.slice(last, m.index) });
        out.push({ text: m[0], href: m[0] });
        last = m.index + m[0].length;
    }
    if (last < text.length) out.push({ text: text.slice(last) });
    return out;
}

export function initials(name: string): string {
    return name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || '?';
}
