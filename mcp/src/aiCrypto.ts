import { createDecipheriv, createHash } from "node:crypto";

export interface AIEncryptedPayload {
  key_slot: string;
  workspace: string;
  wrapped_dek: { wrapped_key: string; pwd_iv?: string };
  content_ciphertext: string;
}

export interface AIWorkspaceKeyEntry {
  workspace: string;
  wrapped_wak: string;
}

function decryptAesGcm(ciphertextB64: string, ivB64: string, key: Buffer): Buffer {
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

export function unwrapWAKWithToken(wrappedWakJson: string, rawToken: string): Buffer {
  const parsed = JSON.parse(wrappedWakJson) as { ct: string; iv: string };
  const tokenKey = createHash("sha256").update(rawToken.trim(), "utf8").digest();
  return decryptAesGcm(parsed.ct, parsed.iv, tokenKey);
}

export function extractPlainTextFromTipTap(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const n = node as { type?: string; text?: string; attrs?: { level?: number }; content?: unknown[] };
  if (n.type === "text") return n.text ?? "";
  if (n.type === "hardBreak") return "\n";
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

export function decryptNoteWithWAK(payload: AIEncryptedPayload, wrappedWakJson: string, rawToken: string): string {
  if (!payload.wrapped_dek?.wrapped_key || !payload.wrapped_dek?.pwd_iv) {
    throw new Error("Missing wrapped DEK or IV");
  }
  const wak = unwrapWAKWithToken(wrappedWakJson, rawToken);
  const dek = decryptAesGcm(payload.wrapped_dek.wrapped_key, payload.wrapped_dek.pwd_iv, wak);
  const contentObj = JSON.parse(payload.content_ciphertext) as { data: string; iv: string };
  const plaintext = decryptAesGcm(contentObj.data, contentObj.iv, dek).toString("utf8");

  if (plaintext.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(plaintext) as { type?: string };
      if (parsed && parsed.type === "doc") {
        return extractPlainTextFromTipTap(parsed).trim();
      }
    } catch {
      // Return raw plaintext if not JSON
    }
  }
  return plaintext;
}
