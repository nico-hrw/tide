export interface AIEncryptedPayload {
    key_slot: string;
    workspace: string;
    wrapped_dek: {
        wrapped_key: string;
        pwd_iv?: string;
    };
    content_ciphertext: string;
}
export interface AIWorkspaceKeyEntry {
    workspace: string;
    wrapped_wak: string;
}
export declare function unwrapWAKWithToken(wrappedWakJson: string, rawToken: string): Buffer;
export declare function extractPlainTextFromTipTap(node: unknown): string;
export declare function decryptNoteWithWAK(payload: AIEncryptedPayload, wrappedWakJson: string, rawToken: string): string;
