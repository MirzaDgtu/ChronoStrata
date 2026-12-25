import { NextRequest, NextResponse } from "next/server";
import { postalRegion } from "@/shared/postal";
import { recipientError } from "@/shared/core";
const origin = process.env.API_ORIGIN || "http://127.0.0.1:58080";
async function callback(req: NextRequest, provider: string) {
  const params = req.nextUrl.searchParams;
  const token = req.cookies.get("cs_guest")?.value;
  const browser = req.cookies.get("cs_oauth")?.value;
  const redirect = (target: string) =>
    new Response(null, {
      status: 303,
      headers: {
        Location: target,
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  const fail = () => redirect("/account?auth=failed");
  if (!browser || !params.get("code") || !params.get("state")) return fail();
  try {
    const upstream = await fetch(origin + "/api/v1/customer/exchange", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": crypto.randomUUID(),
        "User-Agent": req.headers.get("user-agent") || "",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify({
        provider,
        browser,
        state: params.get("state"),
        code: params.get("code"),
        deviceId: params.get("device_id") || "",
      }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(25000),
    });
    if (!upstream.ok)
      return upstream.status === 409
        ? redirect("/account?auth=conflict")
        : fail();
    const linked = upstream.status === 204;
    const res = new NextResponse(null, {
      status: 303,
      headers: {
        Location: linked
          ? "/account/settings?auth=linked"
          : "/account?auth=signed",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
    res.cookies.set("cs_oauth", "", { maxAge: 0, path: "/api/v1/oauth" });
    if (!linked) {
      const result = await upstream.json();
      res.cookies.set("cs_guest", result.token, {
        httpOnly: true,
        secure: req.nextUrl.protocol === "https:",
        sameSite: "lax",
        path: "/api/v1",
      });
    }
    return res;
  } catch {
    return fail();
  }
}

async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname.slice(7);
  const method = req.method;
  if (method === "GET" && (path === "/oauth/yandex" || path === "/oauth/vk"))
    return callback(req, path.slice(7));
  if (
    path === "/customer/exchange" ||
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
  const session =
    path.endsWith("/sessions") ||
    path === "/guest/resume" ||
    path === "/customer/register" ||
    path === "/customer/password";
  const token = req.cookies.get(name)?.value;
  if (path === "/guest/sessions" && method === "POST" && token)
    return NextResponse.json(
      { active: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  const headers = new Headers();
  for (const h of [
    "content-type",
    "idempotency-key",
    "x-file-name",
    "user-agent",
  ])
    if (req.headers.has(h)) headers.set(h, req.headers.get(h)!);
  if (token) headers.set("Authorization", "Bearer " + token);
  const query = path.endsWith("/model")
    ? "?partId=" +
      encodeURIComponent(req.nextUrl.searchParams.get("partId") || "") +
      (req.nextUrl.searchParams.get("format") === "3mf" ? "&format=3mf" : "")
    : "";
  try {
    const body =
      method === "POST" || method === "PUT"
        ? await req.arrayBuffer()
        : undefined;
    if (body && path === "/customer/profile" && method === "PUT") {
      try {
        if (
          !postalRegion(JSON.parse(new TextDecoder().decode(body))?.postalCode)
        )
          return new Response(null, { status: 422 });
      } catch {
        return new Response(null, { status: 400 });
      }
    }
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
    if (
      (path === "/customer/oauth" || path === "/customer/link") &&
      upstream.ok
    ) {
      const { url, browser } = await upstream.json();
      const res = NextResponse.json({ url }, { headers: out });
      res.cookies.set("cs_oauth", browser, {
        httpOnly: true,
        secure: req.nextUrl.protocol === "https:",
        sameSite: "lax",
        maxAge: 600,
        path: "/api/v1/oauth",
      });
      return res;
    }
    if (session && method === "POST" && upstream.ok) {
      const { token, expiresAt, rememberMe } = await upstream.json();
      const res = NextResponse.json({ expiresAt }, { headers: out });
      res.cookies.set(name, token, {
        httpOnly: true,
        sameSite: "lax",
        secure: req.nextUrl.protocol === "https:",
        expires:
          (path === "/customer/sessions" || path === "/customer/password") &&
          rememberMe !== true
            ? undefined
            : new Date(expiresAt),
        path: "/api/v1",
      });
      return res;
    }
    const res = new NextResponse(upstream.body, {
      status: upstream.status,
      headers: out,
    });
    if (
      (session &&
        method === "DELETE" &&
        (upstream.ok || upstream.status === 401)) ||
      (token &&
        upstream.status === 401 &&
        (path === "/orders" || path === "/customer/register"))
    )
      res.cookies.set(name, "", { maxAge: 0, path: "/api/v1" });
    return res;
  } catch {
    return new Response(null, { status: 502 });
  }
}
export { proxy as GET, proxy as PUT, proxy as POST, proxy as DELETE };
