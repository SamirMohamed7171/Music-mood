
const API_BASE = "https://music-mood.inthesontodood1tt.workers.dev";

const moodLabels = {
  happy: "Happy picks",
  sad: "Melancholy picks",
  calm: "Calm picks",
  energetic: "High-energy picks",
  romantic: "Romantic picks",
  gaming: "Gaming soundtracks",
  night: "Late-night picks",
  focus: "Focus music"
};

const state = {
  mood: "happy",
  tracks: [],
  language: "all",
  busy: false
};

const $ = id => document.getElementById(id);
const moodButtons = [...document.querySelectorAll(".mood-card")];

function showStatus(message) {
  $("status").textContent = message;
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function renderTracks() {
  const list = $("track-list");
  list.replaceChildren();

  const visible = state.tracks.filter(track =>
    state.language === "all" ||
    track.language === state.language
  );

  if (!visible.length) {
    const empty = document.createElement("p");
    empty.className = "status";
    empty.textContent = "No tracks in this language filter. Try another one.";
    list.appendChild(empty);
  }

  for (const track of visible) {
    const card = document.createElement("article");
    card.className = "track";

    const thumb = document.createElement(
      track.thumbnail ? "img" : "div"
    );

    thumb.className = "thumb";

    if (track.thumbnail) {
      thumb.src = track.thumbnail;
      thumb.alt = "";
      thumb.loading = "lazy";
    } else {
      thumb.classList.add("placeholder-thumb");
      thumb.textContent = "♫";
    }

    const info = document.createElement("div");
    info.className = "track-info";

    const title = document.createElement("strong");
    title.textContent = track.title;

    const artist = document.createElement("small");
    artist.textContent =
      track.artist || track.channelTitle || "Curated pick";

    info.append(title, artist);

    const play = document.createElement("button");
    play.className = "play-track";
    play.type = "button";
    play.textContent = "▶";
    play.setAttribute("aria-label", `Play ${track.title}`);

    play.addEventListener("click", () => playTrack(track));

    card.append(thumb, info, play);
    list.appendChild(card);
  }

  $("result-count").textContent =
    `${visible.length} TRACK${visible.length === 1 ? "" : "S"}`;

  $("load-more").hidden = true;
}

function showMood(mood) {
  if (!moodLabels[mood]) return;

  state.mood = mood;

  state.tracks = (
    window.MOODWAVE_CATALOG?.[mood] || []
  ).map((track, index) => ({
    ...track,
    id: `${mood}-${index}`
  }));

  $("search-input").value = "";

  moodButtons.forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.mood === mood
    );
  });

  $("results-title").textContent = moodLabels[mood];
  $("discover").hidden = false;
  $("player-panel").hidden = true;
  $("yt-player").replaceChildren();

  renderTracks();

  showStatus(
    state.tracks.length
      ? `${state.tracks.length} handpicked tracks. Choose one to find a playable YouTube version.`
      : "No tracks found in this mood. Check catalogue.js."
  );

  $("discover").scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
}

async function findPlayable(query) {
  if (!API_BASE.startsWith("https://")) {
    throw new Error("The Cloudflare Worker URL is not configured.");
  }

  const url = new URL(`${API_BASE}/search`);
  url.searchParams.set("q", query);

  const response = await fetch(url);
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      data.error || `Worker request failed (${response.status}).`
    );
  }

  if (!Array.isArray(data.items)) {
    throw new Error("The Worker returned an unexpected response.");
  }

  return data.items;
}

async function playTrack(track) {
  if (state.busy) return;

  state.busy = true;

  showStatus(`Finding a playable version of "${track.title}"...`);

  try {
    const query =
      track.query ||
      `${track.title} ${track.artist || ""} official audio`;

    const results = await findPlayable(query);

    if (!results.length) {
      throw new Error(
        "No playable YouTube version was found. Try another track."
      );
    }

    const result = results[0];

    if (!result.videoId) {
      throw new Error("The YouTube result has no video ID.");
    }

    $("player-panel").hidden = false;
    $("playing-title").textContent = track.title;

    $("playing-channel").textContent =
      `${track.artist || result.channelTitle} · ${result.channelTitle}`;

    $("youtube-link").href =
      `https://www.youtube.com/watch?v=${encodeURIComponent(result.videoId)}`;

    const frame = document.createElement("iframe");

    frame.title = `YouTube player: ${track.title}`;

    frame.src =
      `https://www.youtube-nocookie.com/embed/${encodeURIComponent(result.videoId)}?autoplay=1&playsinline=1&rel=0`;

    frame.allow =
      "accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; web-share";

    frame.allowFullscreen = true;

    $("yt-player").replaceChildren(frame);

    $("player-panel").scrollIntoView({
      behavior: "smooth",
      block: "start"
    });

    showStatus(
      "YouTube result found. If playback is restricted, use Open on YouTube."
    );

  } catch (error) {
    showStatus(`Playback error: ${error.message}`);
  } finally {
    state.busy = false;
  }
}

async function searchCustom(query) {
  if (state.busy) return;

  state.busy = true;
  showStatus("Searching YouTube for playable matches...");

  try {
    const results = await findPlayable(query);

    state.tracks = results.map((track, index) => ({
      ...track,
      id: `search-${index}`,
      artist: track.channelTitle,
      language: /[\u0600-\u06ff]/.test(
        track.title + track.channelTitle
      ) ? "Arabic" : "English",
      query: `${track.title} ${track.channelTitle} official audio`
    }));

    $("results-title").textContent = `Results for "${query}"`;
    $("player-panel").hidden = true;

    renderTracks();

    showStatus(
      results.length
        ? `${results.length} playable matches found. Choose one to listen.`
        : "No playable matches found. Try another search."
    );

  } catch (error) {
    showStatus(`Search error: ${error.message}`);
  } finally {
    state.busy = false;
  }
}

moodButtons.forEach(button => {
  button.addEventListener("click", () => {
    showMood(button.dataset.mood);
  });
});

$("language-filter").addEventListener("change", event => {
  state.language = event.target.value;
  renderTracks();
});

$("search-input").addEventListener("keydown", event => {
  if (event.key === "Enter") {
    const query = event.currentTarget.value.trim();

    if (query.length >= 2) {
      searchCustom(query);
    } else {
      showStatus("Enter at least two characters to search.");
    }
  }
});

$("home-link").addEventListener("click", event => {
  event.preventDefault();

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
});

showMood("happy");
