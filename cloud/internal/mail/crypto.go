package mail

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"io"
)

func deriveMailKey(masterKey []byte) []byte {
	h := sha256.New()
	h.Write(masterKey)
	h.Write([]byte("tide-mail-cred-v1"))
	return h.Sum(nil)
}

// EncryptSecret encrypts a mailbox credential using AES-256-GCM with a key derived from masterKey.
func EncryptSecret(masterKey []byte, plaintext string) (string, error) {
	if len(masterKey) == 0 {
		return "", errors.New("master key is empty")
	}
	block, err := aes.NewCipher(deriveMailKey(masterKey))
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", err
	}
	sealed := gcm.Seal(nonce, nonce, []byte(plaintext), nil)
	return base64.StdEncoding.EncodeToString(sealed), nil
}

// DecryptSecret decrypts an encrypted mailbox credential.
func DecryptSecret(masterKey []byte, ciphertextB64 string) (string, error) {
	if len(masterKey) == 0 {
		return "", errors.New("master key is empty")
	}
	raw, err := base64.StdEncoding.DecodeString(ciphertextB64)
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(deriveMailKey(masterKey))
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	if len(raw) < gcm.NonceSize() {
		return "", errors.New("ciphertext too short")
	}
	nonce, data := raw[:gcm.NonceSize()], raw[gcm.NonceSize():]
	plain, err := gcm.Open(nil, nonce, data, nil)
	if err != nil {
		return "", err
	}
	return string(plain), nil
}
