package shop

import (
	"net/http"
	"os"
)

func Page(w http.ResponseWriter, r *http.Request) {
	if os.Getenv("PILOT_MODE") != "test" {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_, _ = w.Write([]byte(`<!doctype html><html lang="ru"><meta charset="utf-8">
 <meta name="viewport" content="width=device-width,initial-scale=1"><title>Тестовая оплата · ChronoStrata</title>
 <style>body{font:18px system-ui;max-width:30rem;margin:12vh auto;padding:1rem;color:#143239}
 button{font:inherit;color:white;background:#075c56;padding:12px 24px;border:0;border-radius:8px}</style>
 <main><small>ChronoStrata · Тестовый режим</small><h1>Проверка оплаты</h1>
 <p>Деньги не списываются. Реквизиты карты не нужны.</p>
 <button disabled>Подтвердить тестовую оплату</button><p role="status"></p></main>
 <script>
 const token=location.hash.slice(1), btn=document.querySelector("button"), statusText=document.querySelector("[role=status]");
 history.replaceState(null,"",location.pathname);
 btn.disabled=!token;
 btn.onclick=async()=>{
 btn.disabled=true;
 try{
 const res=await fetch("/api/v1/sandbox/confirm",{method:"POST",headers:{"Content-Type":"application/json","Idempotency-Key":crypto.randomUUID()},body:JSON.stringify({token})});
 if(!res.ok)throw Error();
 statusText.textContent=(await res.json()).state==="succeeded"?"Тестовая оплата подтверждена. Вернитесь к заказу.":"Нужна проверка оператором.";
 }catch{statusText.textContent="Обновите статус заказа перед повторной попыткой.";btn.disabled=false}
 }
 </script></html>`))
}

func confirmSandbox(r *request) (any, error) {
	in, err := parse[struct{ Token string }](r)
	if err != nil || in.Token == "" {
		return nil, invalid
	}
	err = r.row(`SELECT id FROM payments WHERE provider='sandbox' AND provider_payment_id=$1
 AND created_at>now()-interval '15 minutes'`, in.Token).Scan(&r.id)
	if err != nil {
		return nil, err
	}
	r.body = nil
	return pay(r)
}
