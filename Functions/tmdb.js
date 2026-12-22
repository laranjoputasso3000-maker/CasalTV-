/**
 * Cloudflare Pages Function: proxy TMDB em uma única rota /tmdb.
 * Configure TMDB_READ_TOKEN em Settings > Variables and Secrets > Secret.
 * A credencial permanece no ambiente do Cloudflare, fora do navegador e do GitHub.
 * Chamadas: /tmdb?path=/movie/popular&language=pt-BR
 */
export async function onRequest(context) {
  const { request, env } = context;

  if (request.method !== "GET") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET", "Cache-Control": "no-store" },
    });
  }

  const token = env.TMDB_READ_TOKEN;
  if (!token) {
    return Response.json(
      { error: "TMDB_READ_TOKEN não foi configurado no Cloudflare Pages." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const incomingUrl = new URL(request.url);
  const rawPath = incomingUrl.searchParams.get("path") || "";
  const cleanPath = rawPath.replace(/^\/+/, "");
  const segments = cleanPath.split("/").filter(Boolean);

  if (
    !segments.length || segments.length > 8 ||
    segments.some((segment) => segment === "." || segment === ".." || /[\\]/.test(segment))
  ) {
    return Response.json(
      { error: "Caminho TMDB inválido." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const targetUrl = new URL(
    "https://api.themoviedb.org/3/" + segments.map(encodeURIComponent).join("/"),
  );

  for (const [key, value] of incomingUrl.searchParams.entries()) {
    if (key === "path" || ["api_key", "apikey", "token", "access_token"].includes(key.toLowerCase())) continue;
    targetUrl.searchParams.append(key, value);
  }

  try {
    const upstream = await fetch(targetUrl.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    });

    const headers = new Headers({
      "Content-Type": upstream.headers.get("Content-Type") || "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": upstream.ok ? "public, max-age=60, s-maxage=300" : "no-store",
    });
    const retryAfter = upstream.headers.get("Retry-After");
    if (retryAfter) headers.set("Retry-After", retryAfter);

    return new Response(upstream.body, { status: upstream.status, headers });
  } catch {
    return Response.json(
      { error: "Não foi possível alcançar a API da TMDB." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
