package access

import (
	"context"
	"crypto/rand"
	"crypto/tls"
	"errors"
	"fmt"
	"log/slog"
	"mime"
	"net"
	"net/mail"
	"net/smtp"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

func (s *Service) configureMail() error {
	s.localMail = env("ACCOUNT_MAIL_MODE", "local") == "local"
	if s.localMail {
		s.mailKey = []byte(rand.Text() + rand.Text())
		return nil
	}
	s.mailKey = []byte(os.Getenv("ACCOUNT_MAIL_KEY"))
	u, err := url.Parse(os.Getenv("ACCOUNT_ORIGIN"))
	if os.Getenv("ACCOUNT_MAIL_MODE") != "smtp" || len(s.mailKey) < 32 || err != nil || u.Scheme != "https" || u.Host == "" || u.User != nil || u.RequestURI() != "/" || u.Fragment != "" {
		return errors.New("invalid account mail mode, key or HTTPS origin")
	}
	from, err := mail.ParseAddress(os.Getenv("SMTP_FROM"))
	if err != nil || from.Address != os.Getenv("SMTP_FROM") || os.Getenv("SMTP_HOST") == "" || os.Getenv("SMTP_USER") == "" || os.Getenv("SMTP_PASSWORD") == "" {
		return errors.New("missing SMTP configuration")
	}
	return nil
}

func (s *Service) RunMail(ctx context.Context, logger *slog.Logger) {
	if s.localMail {
		return
	}
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := s.deliverMail(ctx); err != nil && !errors.Is(err, pgx.ErrNoRows) {
				logger.Warn("account mail delivery failed")
			}
		}
	}
}

func (s *Service) deliverMail(ctx context.Context) error {
	var nonce, purpose, email string
	err := s.db.QueryRow(ctx, `UPDATE account_challenges c SET next_delivery=now()+interval '1 minute'
 FROM customer_accounts a WHERE a.principal_id=c.owner_id AND c.nonce=(
 SELECT nonce FROM account_challenges WHERE next_delivery<=now() AND expires_at>now()
 AND local_proof IS NULL ORDER BY next_delivery LIMIT 1 FOR UPDATE SKIP LOCKED)
 RETURNING c.nonce,c.purpose,a.email`).Scan(&nonce, &purpose, &email)
	if err != nil {
		return err
	}
	proof := s.mailProof(nonce, purpose)
	title := "Подтверждение электронной почты"
	body := "Код подтверждения почты: " + proof
	switch purpose {
	case "change":
		title = "Смена пароля"
		body = "Код смены пароля: " + proof
	case "reset":
		title = "Восстановление пароля"
		body = "Задайте новый пароль по ссылке:\r\n" + strings.TrimSuffix(os.Getenv("ACCOUNT_ORIGIN"), "/") + "/reset#" + proof
	}
	if err = sendSMTP(ctx, email, title, body+"\r\nСрок действия — 10 минут с момента запроса. Если вы не запрашивали письмо, проигнорируйте его."); err != nil {
		return err
	}
	_, err = s.db.Exec(ctx, "UPDATE account_challenges SET next_delivery=NULL WHERE nonce=$1", nonce)
	return err
}

func sendSMTP(ctx context.Context, to, title, body string) error {
	host, from := os.Getenv("SMTP_HOST"), os.Getenv("SMTP_FROM")
	d := net.Dialer{Timeout: 5 * time.Second}
	conn, err := d.DialContext(ctx, "tcp", net.JoinHostPort(host, env("SMTP_PORT", "587")))
	if err != nil {
		return err
	}
	defer conn.Close()
	if err = conn.SetDeadline(time.Now().Add(15 * time.Second)); err != nil {
		return err
	}
	client, err := smtp.NewClient(conn, host)
	if err != nil {
		return err
	}
	defer client.Close()
	if err = client.StartTLS(&tls.Config{ServerName: host, MinVersion: tls.VersionTLS12}); err != nil {
		return err
	}
	if err = client.Auth(smtp.PlainAuth("", os.Getenv("SMTP_USER"), os.Getenv("SMTP_PASSWORD"), host)); err != nil {
		return err
	}
	if err = client.Mail(from); err != nil {
		return err
	}
	if err = client.Rcpt(to); err != nil {
		return err
	}
	data, err := client.Data()
	if err != nil {
		return err
	}
	if _, err = fmt.Fprintf(data, "From: ChronoStrata <%s>\r\nTo: <%s>\r\nSubject: %s\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n%s\r\n", from, to, mime.QEncoding.Encode("UTF-8", title), body); err != nil {
		return err
	}
	return data.Close()
}
