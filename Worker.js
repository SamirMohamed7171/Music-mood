/*
  Cloudflare Worker: YouTube search proxy.
  Add YOUTUBE_API_KEY as a Worker secret.
  Optional: add ALLOWED_ORIGIN as a Worker variable, e.g. https://your-site.pages.dev
*/
const CACHE_SECONDS = 60 * 60;
const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...extra } });
}
function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = env.ALLOWED_ORIGIN || "*";
  const permitted = allowed === "*" || origin === allowed;
  return {
    "access-control-allow-origin": permitted ? (allowed === "*" ? "*" : origin) : "null",
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "Content-Type",
    "access-control-max-age": "86400",
    "vary": "Origin"
  };
}
function isAllowedRegion(video, region = "EG") {
  const restriction = video.contentDetails?.regionRestriction;
  if (!restriction) return true;
  if (Array.isArray(restriction.blocked) && restriction.blocked.includes(region)) return false;
  if (Array.isArray(restriction.allowed) && !restriction.allowed.includes(region)) return false;
  return true;
}
export default {
  async fetch(request, env, ctx) {
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const url = new URL(request.url);
    if (request.method !== "GET" || url.pathname !== "/search") {
      return json({ error: "Not found" }, 404, cors);
    }
    if (cors["access-control-allow-origin"] === "null") return json({ error: "Origin not allowed" }, 403, cors);
    if (!env.YOUTUBE_API_KEY) return json({ error: "Worker is missing its YOUTUBE_API_KEY secret." }, 500, cors);

    const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
    const pageToken = (url.searchParams.get("pageToken") || "").trim().slice(0, 300);
    if (q.length < 2) return json({ error: "Enter at least two characters." }, 400, cors);

    const cacheKey = new Request(`${url.origin}/search-cache?q=${encodeURIComponent(q.toLowerCase())}&page=${encodeURIComponent(pageToken)}`, request);
    const cache = caches.default;
    const cached = await cache.match(cacheKey);
    if (cached) {
      const headers = new Headers(cached.headers);
      for (const [key, value] of Object.entries(cors)) headers.set(key, value);
      return new Response(cached.body, { status: cached.status, headers });
    }

    try {
      const searchUrl = new URL("https://www.googleapis.com/youtube/v3/search");
      searchUrl.search = new URLSearchParams({
        key: env.YOUTUBE_API_KEY,
        part: "snippet",
        type: "video",
        videoCategoryId: "10",
        videoEmbeddable: "true",
        videoSyndicated: "true",
        safeSearch: "strict",
        regionCode: "EG",
        maxResults: "25",
        q,
        ...(pageToken ? { pageToken } : {})
      }).toString();

      const searchResponse = await fetch(searchUrl);
      const searchData = await searchResponse.json();
      if (!searchResponse.ok) {
        const message = searchData?.error?.message || "YouTube search request failed.";
        return json({ error: message }, searchResponse.status, cors);
      }
      const ids = (searchData.items || []).map(item => item.id?.videoId).filter(Boolean);
      if (!ids.length) return json({ items: [], nextPageToken: null }, 200, { ...cors, "cache-control": `public, max-age=${CACHE_SECONDS}` });

      const detailsUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
      detailsUrl.search = new URLSearchParams({
        key: env.YOUTUBE_API_KEY,
        part: "status,contentDetails",
        id: ids.join(",")
      }).toString();
      const detailsResponse = await fetch(detailsUrl);
      const detailsData = await detailsResponse.json();
      if (!detailsResponse.ok) {
        return json({ error: detailsData?.error?.message || "Could not verify video availability." }, detailsResponse.status, cors);
      }

      const playable = new Map((detailsData.items || [])
        .filter(video => video.status?.embeddable === true && isAllowedRegion(video, "EG"))
        .map(video => [video.id, video]));
      const items = (searchData.items || []).filter(item => playable.has(item.id?.videoId)).map(item => {
        const snippet = item.snippet || {};
        const videoId = item.id.videoId;
        const thumbs = snippet.thumbnails || {};
        const thumbnail = thumbs.medium?.url || thumbs.high?.url || thumbs.default?.url || "";
        return {
          videoId,
          title: snippet.title || "Unknown title",
          channelTitle: snippet.channelTitle || "Unknown channel",
          thumbnail,
          publishedAt: snippet.publishedAt || ""
        };
      });

      const body = JSON.stringify({ items, nextPageToken: searchData.nextPageToken || null });
      const response = new Response(body, {
        status: 200,
        headers: { ...JSON_HEADERS, ...cors, "cache-control": `public, max-age=${CACHE_SECONDS}` }
      });
      ctx.waitUntil(cache.put(cacheKey, response.clone()));
      return response;
    } catch (error) {
      return json({ error: "Unexpected server error. Please try again." }, 500, cors);
    }
  }
};
