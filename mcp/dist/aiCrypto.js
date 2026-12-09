import { createDecipheriv, createHash } from "node:crypto";
function decryptAesGcm(ciphertextB64, ivB64, key) {
    const raw = Buffer.from(ciphertextB64, "base64");
    const iv = Buffer.from(ivB64, "base64");
    if (raw.length < 17) {
        throw new Error("Ciphertext too short");
    }
    const ct = raw.subarray(0, raw.length - 16);
    const tag = raw.subarray(raw.length - 16);
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]);
}
export function unwrapWAKWithToken(wrappedWakJson, rawToken) {
    const parsed = JSON.parse(wrappedWakJson);
    const tokenKey = createHash("sha256").update(rawToken.trim(), "utf8").digest();
    return decryptAesGcm(parsed.ct, parsed.iv, tokenKey);
}
export function extractPlainTextFromTipTap(node) {
    if (!node || typeof node !== "object")
        return "";
    const n = node;
    if (n.type === "text")
        return n.text ?? "";
    if (n.type === "hardBreak")
        return "\n";
    const children = Array.isArray(n.content) ? n.content.map(extractPlainTextFromTipTap).join("") : "";
    if (n.type === "heading") {
        const level = Math.min(6, Math.max(1, n.attrs?.level ?? 1));
        return `${"#".repeat(level)} ${children}\n\n`;
    }
    if (n.type === "paragraph" || n.type === "codeBlock" || n.type === "blockquote") {
        return `${children}\n\n`;
    }
    if (n.type === "listItem" || n.type === "taskItem") {
        return `- ${children.trim()}\n`;
    }
    return children;
}
export function decryptNoteWithWAK(payload, wrappedWakJson, rawToken) {
    if (!payload.wrapped_dek?.wrapped_key || !payload.wrapped_dek?.pwd_iv) {
        throw new Error("Missing wrapped DEK or IV");
    }
    const wak = unwrapWAKWithToken(wrappedWakJson, rawToken);
    const dek = decryptAesGcm(payload.wrapped_dek.wrapped_key, payload.wrapped_dek.pwd_iv, wak);
    const contentObj = JSON.parse(payload.content_ciphertext);
    const plaintext = decryptAesGcm(contentObj.data, contentObj.iv, dek).toString("utf8");
    if (plaintext.trim().startsWith("{")) {
        try {
            const parsed = JSON.parse(plaintext);
            if (parsed && parsed.type === "doc") {
                return extractPlainTextFromTipTap(parsed).trim();
            }
        }
        catch {
            // Return raw plaintext if not JSON
        }
    }
    return plaintext;
}
