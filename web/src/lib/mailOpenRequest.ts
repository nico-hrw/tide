/**
 * "Open this mail": `tide://mail/<id>` links in notes ask for a message. The Mail tab is mounted only while it is
 * open, so the id waits here until the workspace is there to take it.
 */

export const OPEN_MAIL_EVENT = 'tide:open-mail';

let pending: string | null = null;

const MAIL_HREF = /^tide:\/\/mail\/([A-Za-z0-9_-]{1,100})$/;

/** The mail id of a `tide://mail/<id>` link, or null for any other link. */
export function parseTideMailHref(href: string): string | null {
    const m = MAIL_HREF.exec(href.trim());
    return m ? m[1] : null;
}

/** Remembers the id and tells the app to show the Mail tab. */
export function requestOpenMail(id: string): void {
    pending = id;
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(OPEN_MAIL_EVENT, { detail: { id } }));
}

/** Hands out the waiting id once. */
export function takePendingMail(): string | null {
    const id = pending;
    pending = null;
    return id;
}
