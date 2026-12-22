import { NextRequest, NextResponse } from "next/server";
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
      encodeURIComponent(req.nextUrl.searchParams.get("partId") || "")
    : "";
  try {
    const upstream = await fetch(origin + "/api/v1" + path + query, {
      method,
      headers,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(35000),
      body: method === "POST" ? await req.arrayBuffer() : undefined,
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
