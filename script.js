/* Set this to your deployed Cloudflare Worker URL. */
const API_BASE = "PASTE_YOUR_WORKER_URL_HERE";
const moodLabels = {
  happy: "Happy picks", sad: "Melancholy picks", calm: "Calm picks",
  energetic: "High-energy picks", romantic: "Romantic picks",
  gaming: "Gaming soundtracks", night: "Late-night picks", focus: "Focus music"
};
const state = { mood: "happy", tracks: [], query: "", language: "all", busy: false };
const $ = (id) => document.getElementById(id);
const moodButtons = [...document.querySelectorAll(".mood-card")];
function apiReady() { return API_BASE.startsWith("https://") && !API_BASE.includes("PASTE_"); }
function showStatus(message) { $("status").textContent = message; }
function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (c) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}
function renderTracks() {
  const list = $("track-list"); list.innerHTML = "";
  const visible = state.tracks.filter(t => state.language === "all" || t.language === state.language);
  if (!visible.length) list.innerHTML = '<p class="status">No tracks in this language filter. Try another one.</p>';
  for (const track of visible) {
    const card = document.createElement("article"); card.className = "track";
    const thumb = track.thumbnail ? `<img class="thumb" loading="lazy" src="${escapeHtml(track.thumbnail)}" alt="">` : '<div class="thumb placeholder-thumb">♫</div>';
    card.innerHTML = `${thumb}<div class="track-info"><strong>${escapeHtml(track.title)}</strong><small>${escapeHtml(track.artist || track.channelTitle || "Curated pick")}</small></div><button class="play-track" type="button" aria-label="Play ${escapeHtml(track.title)}">▶</button>`;
    card.querySelector("button").addEventListener("click", () => playTrack(track)); list.appendChild(card);
  }
  $("result-count").textContent = `${visible.length} TRACK${visible.length === 1 ? "" : "S"}`;
  $("load-more").hidden = true;
}
function showMood(mood) {
  state.mood = mood; state.query = "";
  state.tracks = (window.MOODWAVE_CATALOG?.[mood] || []).map((t, i) => ({ ...t, id: `${mood}-${i}` }));
  $("search-input").value = "";
  moodButtons.forEach(b => b.classList.toggle("active", b.dataset.mood === mood));
  $("results-title").textContent = moodLabels[mood]; $("discover").hidden = false;
  $("player-panel").hidden = true; $("yt-player").replaceChildren();
  renderTracks();
  showStatus(`${state.tracks.length} handpicked tracks. Choose one to find an Egypt-playable YouTube version.`);
}
async function findPlayable(query) {
  if (!apiReady()) throw new Error("Add your Cloudflare Worker URL in script.js first. See README.md.");
  const response = await fetch(`${API_BASE}/search?${new URLSearchParams({ q: query, pageToken: "" })}`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data.items || [];
}
async function playTrack(track) {
  if (state.busy) return;
  state.busy = true; showStatus(`Finding a playable version of “${track.title}”...`);
  try {
    const results = await findPlayable(track.query || `${track.title} ${track.artist || ""} official audio`);
    if (!results.length) throw new Error("No embeddable Egypt-available version was found. Try another track.");
    const result = results[0];
    $("player-panel").hidden = false; $("playing-title").textContent = track.title;
    $("playing-channel").textContent = `${track.artist || result.channelTitle} · YouTube result: ${result.channelTitle}`;
    $("youtube-link").href = `https://www.youtube.com/watch?v=${encodeURIComponent(result.videoId)}`;
    const frame = document.createElement("iframe"); frame.title = `YouTube player: ${track.title}`;
    frame.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(result.videoId)}?autoplay=1&playsinline=1&rel=0`;
    frame.allow = "accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; web-share"; frame.allowFullscreen = true;
    $("yt-player").replaceChildren(frame); $("player-panel").scrollIntoView({ behavior: "smooth", block: "start" });
    showStatus("Playing a version that passed YouTube's embeddable and Egypt-region checks. If playback is blocked by a later platform restriction, use Open on YouTube.");
  } catch (error) { showStatus(error.message); }
  finally { state.busy = false; }
}
async function searchCustom(query) {
  if (!apiReady()) { showStatus("Setup needed: add your Cloudflare Worker URL in script.js. See README.md."); return; }
  state.busy = true; showStatus("Searching YouTube for playable matches...");
  try {
    const results = await findPlayable(query);
    state.tracks = results.map((t, i) => ({ ...t, id: `search-${i}`, artist: t.channelTitle, language: /[\u0600-\u06ff]/.test(t.title+t.channelTitle) ? "Arabic" : "English", query: `${t.title} ${t.channelTitle} official audio` }));
    renderTracks(); showStatus(results.length ? "Choose a result to play." : "No playable matches. Try another search.");
  } catch (error) { showStatus(`Couldn't search: ${error.message}`); }
  finally { state.busy = false; }
}
moodButtons.forEach(button => button.addEventListener("click", () => showMood(button.dataset.mood)));
$("language-filter").addEventListener("change", (event) => { state.language = event.target.value; renderTracks(); });
$("search-input").addEventListener("keydown", (event) => {
  if (event.key === "Enter") { const query = event.currentTarget.value.trim(); if (query) { state.query = query; searchCustom(query); } }
});
$("home-link").addEventListener("click", (event) => { event.preventDefault(); window.scrollTo({ top: 0, behavior: "smooth" }); });
showMood("happy");
