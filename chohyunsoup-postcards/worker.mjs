const securityHeaders = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; form-action 'self'; base-uri 'none'; object-src 'none'"
};

export function createSite(handleApi, files) {
  return {
    async fetch(request, env) {
      const { pathname } = new URL(request.url);
      if (pathname.startsWith("/api/")) {
        const result = await handleApi(request, env);
        const response = new Response(result.body, result);
        response.headers.set("X-Content-Type-Options", "nosniff");
        response.headers.set("Cache-Control", "no-store");
        return response;
      }
      if (!["GET", "HEAD"].includes(request.method)) {
        return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
      }
      if (/^\/music\/christmas-0[1-4]\.mp3$/.test(pathname) && env.ASSETS) {
        return env.ASSETS.fetch(request);
      }
      const path = pathname === "/" ? "/index.html" : pathname;
      if (!Object.hasOwn(files, path)) return new Response("페이지를 찾을 수 없어.", { status: 404 });
      const { type, content, binary } = files[path];
      const headers = {
        ...securityHeaders,
        "Content-Type": type,
        "Cache-Control": binary ? "public, max-age=3600" : "no-cache"
      };
      if (request.method === "HEAD") return new Response(null, { headers });
      const body = binary ? Uint8Array.from(atob(content), c => c.charCodeAt(0)) : content;
      return new Response(body, { headers });
    }
  };
}
