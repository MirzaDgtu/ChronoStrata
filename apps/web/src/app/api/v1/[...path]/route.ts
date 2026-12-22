import { NextRequest, NextResponse } from "next/server";
import { postalRegion } from "@/shared/postal";
import { recipientError } from "@/shared/core";
const origin = process.env.API_ORIGIN || "http://127.0.0.1:58080";
async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname.slice(7);
  const method = req.method;
  if (
    !/^\/[a-z0-9/-]+$/.test(path) ||
    path.includes("//") ||
    path === "/payments/webhook"
  )
    return new Response(null, { status: 404 });
  if (
    method !== "GET" &&
    req.headers.get("origin") !==
      req.nextUrl.protocol + "//" + req.headers.get("host")
  )
    return new Response(null, { status: 403 });
  const name = path.startsWith("/operator/") ? "cs_staff" : "cs_guest";
  const session = path.endsWith("/sessions") || path === "/guest/resume";
  const token = req.cookies.get(name)?.value;
  if (path === "/guest/sessions" && method === "POST" && token)
    return NextResponse.json(
      { active: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  const headers = new Headers();
  for (const h of ["content-type", "idempotency-key"])
    if (req.headers.has(h)) headers.set(h, req.headers.get(h)!);
  if (token) headers.set("Authorization", "Bearer " + token);
  const query = path.endsWith("/model")
    ? "?partId=" +
      encodeURIComponent(req.nextUrl.searchParams.get("partId") || "") +
      (req.nextUrl.searchParams.get("format") === "3mf" ? "&format=3mf" : "")
    : "";
  try {
    const body = method === "POST" ? await req.arrayBuffer() : undefined;
    if (body && (path === "/quotes" || path === "/checkout")) {
      let data;
      try {
        data = JSON.parse(new TextDecoder().decode(body));
      } catch {
        return new Response(null, { status: 400 });
      }
      let code;
      if (path === "/quotes") {
        const lines = String(data?.requirements).split("\n");
        const field = (name: string) =>
          lines
            .find((line) => line.startsWith(name + ": "))
            ?.slice(name.length + 2) ?? "";
        if (recipientError(field)) return new Response(null, { status: 422 });
        code = field("Индекс");
      } else code = /^(\d{6}), /.exec(String(data?.deliveryAddress))?.[1];
      if (!code || !postalRegion(code))
        return new Response(null, { status: 422 });
    }
    const upstream = await fetch(origin + "/api/v1" + path + query, {
      method,
      headers,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(35000),
      body,
    });
    const out = new Headers({
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    });
    for (const h of ["content-type", "content-security-policy"])
      if (upstream.headers.has(h)) out.set(h, upstream.headers.get(h)!);
    if (session && method === "POST" && upstream.ok) {
      const { token, expiresAt } = await upstream.json();
      const res = NextResponse.json({ expiresAt }, { headers: out });
      res.cookies.set(name, token, {
        httpOnly: true,
        sameSite: "lax",
        secure: req.nextUrl.protocol === "https:",
        expires: new Date(expiresAt),
        path: "/api/v1",
      });
      return res;
    }
    const res = new NextResponse(upstream.body, {
      status: upstream.status,
      headers: out,
    });
    if (
      session &&
      method === "DELETE" &&
      (upstream.ok || upstream.status === 401)
    )
      res.cookies.set(name, "", { maxAge: 0, path: "/api/v1" });
    return res;
  } catch {
    return new Response(null, { status: 502 });
  }
}
export { proxy as GET, proxy as POST, proxy as DELETE };
