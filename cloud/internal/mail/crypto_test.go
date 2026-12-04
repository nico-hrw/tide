package mail

import "testing"

func TestEncryptDecryptSecret(t *testing.T) {
	key := []byte("01234567890123456789012345678901")
	otherKey := []byte("abcdefghijklmnopqrstuvwxyz012345")
	secret := "super-secret-app-password-!@#"

	enc, err := EncryptSecret(key, secret)
	if err != nil {
		t.Fatalf("EncryptSecret failed: %v", err)
	}
	if enc == secret || enc == "" {
		t.Fatalf("expected non-empty encrypted output different from plaintext")
	}

	dec, err := DecryptSecret(key, enc)
	if err != nil {
		t.Fatalf("DecryptSecret failed: %v", err)
	}
	if dec != secret {
		t.Fatalf("expected %q, got %q", secret, dec)
	}

	if _, err := DecryptSecret(otherKey, enc); err == nil {
		t.Fatalf("expected DecryptSecret with wrong key to fail")
	}
}
