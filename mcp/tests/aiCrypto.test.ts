import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptNoteWithWAK } from "../src/aiCrypto.js";

function encryptAesGcm(plaintext: Buffer, key: Buffer): { ctB64: string; ivB64: string } {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
  return { ctB64: ct.toString("base64"), ivB64: iv.toString("base64") };
}

describe("decryptNoteWithWAK", () => {
  it("unwraps WAK with token hash, unwraps DEK, and decrypts TipTap JSON content", () => {
    const rawToken = "tide_pat_deadbeef01234567";
    const wak = randomBytes(32);
    const dek = randomBytes(32);

    const tokenKey = createHash("sha256").update(rawToken, "utf8").digest();
    const wrappedWak = encryptAesGcm(wak, tokenKey);
    const wrappedDek = encryptAesGcm(dek, wak);

    const tiptapDoc = JSON.stringify({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "InfoRecht" }] },
        { type: "paragraph", content: [{ type: "text", text: "DSGVO Art. 6" }] },
      ],
    });
    const encContent = encryptAesGcm(Buffer.from(tiptapDoc, "utf8"), dek);

    const result = decryptNoteWithWAK(
      {
        key_slot: "ai:Uni",
        workspace: "Uni",
        wrapped_dek: { wrapped_key: wrappedDek.ctB64, pwd_iv: wrappedDek.ivB64 },
        content_ciphertext: JSON.stringify({ data: encContent.ctB64, iv: encContent.ivB64 }),
      },
      JSON.stringify({ ct: wrappedWak.ctB64, iv: wrappedWak.ivB64 }),
      rawToken,
    );

    expect(result).toBe("# InfoRecht\n\nDSGVO Art. 6");
  });
});
