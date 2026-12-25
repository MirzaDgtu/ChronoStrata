package access

import (
	"bytes"
	"strings"
	"testing"

	"golang.org/x/crypto/bcrypt"
)

func TestArgonPassword(t *testing.T) {
	password := strings.Repeat("a", 72) + "suffix"
	hash, err := hashPassword(t.Context(), password)
	if err != nil {
		t.Fatal(err)
	}
	if !matchesPassword(t.Context(), hash, password) || matchesPassword(t.Context(), hash, password[:72]) {
		t.Fatal("expected verification of the entire password")
	}
	for _, bad := range [][]byte{[]byte("invalid"), hash[:len(hash)-1], bytes.Replace(hash, []byte("65536"), []byte("99999999"), 1)} {
		if matchesPassword(t.Context(), bad, password) {
			t.Fatal("accepted malformed or unsupported profile")
		}
	}
}

func BenchmarkPassword(b *testing.B) {
	b.ReportAllocs()
	b.RunParallel(func(pb *testing.PB) {
		for pb.Next() {
			if _, err := hashPassword(b.Context(), "benchmark-password"); err != nil {
				b.Error(err)
			}
		}
	})
}

func TestPasswordUpgrade(t *testing.T) {
	s, call := setup(t)
	read := func() []byte {
		var hash []byte
		if err := s.db.QueryRow(t.Context(), "SELECT password_hash FROM principals WHERE email='admin@example.org'").Scan(&hash); err != nil {
			t.Fatal(err)
		}
		return hash
	}
	first := read()
	prefix := []byte("$argon2id$v=19$m=65536,t=3,p=2$")
	if !bytes.HasPrefix(first, prefix) {
		t.Fatal("bootstrap did not use Argon2id")
	}
	legacy, err := bcrypt.GenerateFromPassword([]byte("unique-test-credential"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.db.Exec(t.Context(), "UPDATE principals SET password_hash=$1 WHERE email='admin@example.org'", legacy); err != nil {
		t.Fatal(err)
	}
	const body = `{"email":"admin@example.org","password":"unique-test-credential"}`
	call("POST", "/operator/sessions", "", "bad", `{"email":"admin@example.org","password":"wrong"}`, 401)
	if !bytes.Equal(read(), legacy) {
		t.Fatal("failed login changed hash")
	}
	call("POST", "/operator/sessions", "", "upgrade", body, 201)
	upgraded := read()
	if !bytes.HasPrefix(upgraded, prefix) || bytes.Equal(upgraded, first) {
		t.Fatal("expected new Argon2id hash with fresh salt")
	}
	call("POST", "/operator/sessions", "", "again", body, 201)
	if !bytes.Equal(read(), upgraded) {
		t.Fatal("unnecessary rehash")
	}
}
