package access

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"strings"

	"golang.org/x/crypto/argon2"
	"golang.org/x/crypto/bcrypt"
)

// Accept only known PHC profiles. Stored parameters never control allocations.
const passwordProfile = "$argon2id$v=19$m=65536,t=3,p=2$"

// Bound concurrent work across all callers, including unknown accounts.
var passwordSlots = make(chan struct{}, 2)

func deriveKey(ctx context.Context, password string, salt []byte) ([]byte, error) {
	select {
	case passwordSlots <- struct{}{}:
		defer func() { <-passwordSlots }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	return argon2.IDKey([]byte(password), salt, 3, 64*1024, 2, 32), nil
}

func validPassword(password string) bool {
	return len(password) >= 12 && len(password) <= 256
}

func hashPassword(ctx context.Context, password string) ([]byte, error) {
	salt := make([]byte, 16)
	rand.Read(salt)
	key, err := deriveKey(ctx, password, salt)
	if err != nil {
		return nil, err
	}
	enc := base64.RawStdEncoding
	return []byte(passwordProfile + enc.EncodeToString(salt) + "$" + enc.EncodeToString(key)), nil
}

func matchesPassword(ctx context.Context, hash []byte, password string) bool {
	if len(hash) == 0 {
		// Spend the same work on an unknown email.
		_, _ = deriveKey(ctx, password, make([]byte, 16))
		return false
	}
	if strings.HasPrefix(string(hash), "$2") {
		return len(password) <= 72 && bcrypt.CompareHashAndPassword(hash, []byte(password)) == nil
	}
	fields, ok := strings.CutPrefix(string(hash), passwordProfile)
	if !ok {
		return false
	}
	saltText, keyText, ok := strings.Cut(fields, "$")
	if !ok || len(saltText) != 22 || len(keyText) != 43 {
		return false
	}
	enc := base64.RawStdEncoding.Strict()
	salt, err := enc.DecodeString(saltText)
	if err != nil || len(salt) != 16 {
		return false
	}
	want, err := enc.DecodeString(keyText)
	if err != nil || len(want) != 32 {
		return false
	}
	got, err := deriveKey(ctx, password, salt)
	return err == nil && subtle.ConstantTimeCompare(got, want) == 1
}
