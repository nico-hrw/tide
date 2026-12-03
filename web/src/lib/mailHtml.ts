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

/**
 * Removes what could make the frame load or navigate on its own: meta refresh (would send the reader to a
 * tracking address), base, link, iframe, object, embed, forms and scripts. The sandbox and CSP already stop
 * most of these; this is the second line of defence.
 */
export function sanitizeMailHtml(html: string): string {
    if (typeof DOMParser === 'undefined') return html;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script, meta, link, base, iframe, frame, frameset, object, embed, applet, form, noscript, portal').forEach((el) => el.remove());
    doc.querySelectorAll('*').forEach((el) => {
        for (const attr of Array.from(el.attributes)) {
            if (/^on/i.test(attr.name) || ((attr.name === 'href' || attr.name === 'src' || attr.name === 'action' || attr.name === 'formaction') && /^\s*(javascript|vbscript|data:text\/html)/i.test(attr.value))) {
                el.removeAttribute(attr.name);
            }
        }
    });
    return doc.body.innerHTML;
}

const IMG_TAG_RE = /<img\b[^>]*>/gi;
const SRC_ATTR_RE = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i;

const decodeAmp = (s: string) => s.replace(/&amp;/gi, '&');

/**
 * After the user allowed images, their addresses point to Tide's image proxy. The browser then only talks to
 * Tide (the app's Content-Security-Policy stays strict) and the sender never sees the reader's address.
 * Every other image source is dropped: relative addresses would otherwise be fetched from Tide itself with the
 * reader's session. srcset and CSS background images stay blocked.
 */
export function proxyRemoteImages(html: string): string {
    return html.replace(IMG_TAG_RE, (tag) => {
        const clean = tag.replace(/\bsrcset\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');
        const m = SRC_ATTR_RE.exec(clean);
        if (!m) return clean;
        const quote = m[1] !== undefined ? '"' : "'";
        const url = decodeAmp((m[1] ?? m[2] ?? '').trim());
        if (/^data:image\//i.test(url)) return clean;
        const abs = url.startsWith('//') ? `https:${url}` : url;
        if (!/^https?:\/\//i.test(abs)) return clean.replace(SRC_ATTR_RE, '');
        return clean.replace(SRC_ATTR_RE, `src=${quote}${IMAGE_PROXY_PATH}?u=${encodeURIComponent(abs)}${quote}`);
    });
}

export function buildMailSrcDoc(html: string, allowRemoteImages: boolean, origin: string = typeof window !== 'undefined' ? window.location.origin : ''): string {
    // Allowed images may only come from the proxy path of Tide itself (not from "self" in general).
    const img = allowRemoteImages ? `data: ${origin}${IMAGE_PROXY_PATH}` : 'data:';
    const csp = `default-src 'none'; img-src ${img}; style-src 'unsafe-inline'; font-src data:; media-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'`;
    const clean = sanitizeMailHtml(html);
    const body = allowRemoteImages ? proxyRemoteImages(clean) : clean;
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
