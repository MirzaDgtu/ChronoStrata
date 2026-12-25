import "../../prototype/screen.css";
import "./web.css";
import { CustomerSession } from "@/shared/account-nav";
import { Header } from "@/shared/ui";
export const metadata = {
  title: "ChronoStrata",
  icons: { icon: "/favicon.png" },
  referrer: "no-referrer",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" data-theme="dark" suppressHydrationWarning>
      <body>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if(localStorage.getItem('chronostrata.theme')==='light')document.documentElement.dataset.theme='light'}catch{}",
          }}
        />
        <CustomerSession>
          <Header />
          <main className="wrap">{children}</main>
        </CustomerSession>
        <footer className="wrap">
          <span>Приватная передача модели на сервер</span>
          <span>Тестовый режим</span>
        </footer>
      </body>
    </html>
  );
}
