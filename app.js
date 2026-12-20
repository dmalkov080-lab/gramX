




import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

// ==========================================
// gramX — CONFIG
// ==========================================

const SUPABASE_URL = "https://vuroddzspugvodsmrbby.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_N-aYa28YZGYW-Jxb5_5Gxg_0a_JGTjf";
const BUCKET = "chat-media";

const ICE_SERVERS = [
  { urls: "stun:stun.relay.metered.ca:80" }
];

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $ = id => document.getElementById(id);

// ==========================================
// STATE
// ==========================================

let user = null;
let profile = null;

let activeConversation = null;
let activeFriend = null;

let realtimeChannel = null;
let signalChannel = null;

let recorder = null;
let recordingStream = null;
let audioChunks = [];
let sendingMedia = false;

let peer = null;
let localStream = null;
let remoteStream = null;

let currentCall = null;
let incomingCall = null;

let callMode = "audio";
let isCaller = false;
let muted = false;
let cameraOff = false;
let facingMode = "user";

let pendingCandidates = [];
let outgoingCandidates = [];
let signalingReady = false;

let loadedMessages = [];
let callHistory = [];

try {
  callHistory = JSON.parse(localStorage.getItem("gramx_calls") || "[]");
} catch {
  callHistory = [];
}

// ==========================================
// HELPERS
// ==========================================

function notify(message) {
  const n = $("notice");

  if (!n) {
    console.log("[gramX]", message);
    return;
  }

  n.textContent = message;
  n.classList.add("show");

  clearTimeout(notify.timer);

  notify.timer = setTimeout(() => {
    n.classList.remove("show");
  }, 3500);
}

function escapeText(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function setText(id, value) {
  const element = $(id);
  if (element) element.textContent = value;
}

function setDisabled(id, value) {
  const element = $(id);
  if (element) element.disabled = value;
}

function formatTime(date) {
  return new Date(date).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return "0:00";

  const minutes = Math.floor(seconds / 60);
  const rest = Math.floor(seconds % 60);

  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

function getErrorMessage(error) {
  return error?.message || String(error || "Неизвестная ошибка");
}

// ==========================================
// EXTRA STYLES
// ==========================================

function installExtraStyles() {
  if ($("gramx-extra-styles")) return;

  const style = document.createElement("style");
  style.id = "gramx-extra-styles";

  style.textContent = `
    #chatList .chatitem {
      display: block;
      width: 100%;
      text-align: left;
      cursor: pointer;
      border: 0;
      font: inherit;
      color: inherit;
      position: relative;
      z-index: 1;
      pointer-events: auto;
    }

    #chatList .chatitem strong {
      display: block;
    }

    #chatList .chatitem.active {
      background: rgba(51,144,236,.15);
    }

    .bubble {
      position: relative;
      max-width: min(78%, 440px);
      overflow-wrap: anywhere;
      animation: gramxMessageIn .18s ease-out;
    }

    .bubble.mine,
    .bubble.outgoing {
      margin-left: auto;
    }

    .bubble:not(.mine) {
      margin-right: auto;
    }

    @keyframes gramxMessageIn {
      from { opacity: 0; transform: translateY(5px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .bubble-time {
      display: block;
      text-align: right;
      font-size: 10px;
      opacity: .58;
      margin-top: 6px;
    }

    .voice-message {
      display: flex;
      align-items: center;
      gap: 11px;
      min-width: 220px;
      max-width: 310px;
      padding: 5px 0;
    }

    .voice-play {
      border: 0;
      width: 42px;
      height: 42px;
      flex: 0 0 42px;
      border-radius: 50%;
      background: var(--primary, #3390ec);
      color: white;
      font-size: 17px;
      cursor: pointer;
    }

    .voice-content {
      flex: 1;
      min-width: 0;
    }

    .voice-wave {
      height: 34px;
      display: flex;
      align-items: center;
      gap: 3px;
      overflow: hidden;
      cursor: pointer;
    }

    .voice-wave span {
      width: 3px;
      min-width: 3px;
      border-radius: 5px;
      height: var(--h);
      background: #8da3b8;
      opacity: .8;
    }

    .voice-wave span.played {
      background: var(--primary, #3390ec);
      opacity: 1;
    }

    .voice-duration {
      display: block;
      font-size: 11px;
      opacity: .65;
      margin-top: 2px;
    }

    .voice-hidden-audio {
      display: none;
    }

    .gramx-panel {
      position: fixed;
      z-index: 999;
      inset: 0;
      background: rgba(0,0,0,.42);
      display: flex;
      justify-content: center;
      align-items: center;
      padding: 16px;
    }

    .gramx-panel-card {
      width: min(440px, 100%);
      max-height: 85vh;
      overflow-y: auto;
      background: var(--panel, #fff);
      color: var(--text, #222);
      border-radius: 22px;
      padding: 20px;
      box-shadow: 0 18px 60px rgba(0,0,0,.2);
    }

    .gramx-panel-card h2 {
      margin: 0 0 16px;
    }

    .gramx-panel-card button,
    .gramx-panel-card input {
      font: inherit;
    }

    .gramx-panel-card button {
      border: 0;
      border-radius: 12px;
      padding: 11px 14px;
      margin: 4px;
      cursor: pointer;
      background: var(--primary, #3390ec);
      color: white;
    }

    .gramx-panel-card .secondary {
      background: rgba(120,130,145,.14);
      color: inherit;
    }

    .gramx-panel-close {
      float: right;
      background: transparent !important;
      color: inherit !important;
      font-size: 22px !important;
      padding: 0 6px !important;
    }

    .gramx-setting-row {
      padding: 12px 0;
      border-bottom: 1px solid rgba(120,130,145,.18);
    }

    .gramx-setting-row label {
      display: block;
      margin-bottom: 8px;
      font-weight: 600;
    }

    .gramx-search {
      width: 100%;
      padding: 10px 13px;
      border-radius: 12px;
      border: 1px solid rgba(120,130,145,.25);
      background: var(--panel, white);
      color: var(--text, #222);
      margin: 8px 0;
      outline: none;
    }

    .gramx-empty {
      padding: 22px;
      text-align: center;
      opacity: .6;
    }

    .gramx-chat-preview {
      display: block;
      opacity: .65;
      font-size: 12px;
      margin-top: 5px;
    }

    .gramx-call-entry {
      padding: 12px;
      border-bottom: 1px solid rgba(120,130,145,.16);
    }

    .gramx-wallpaper-purple {
      --chat-wallpaper: linear-gradient(135deg,#21133d,#44306b);
    }

    .gramx-wallpaper-blue {
      --chat-wallpaper: linear-gradient(135deg,#102b49,#28618b);
    }

    .gramx-wallpaper-night {
      --chat-wallpaper: linear-gradient(135deg,#101820,#263746);
    }

    .gramx-wallpaper-lavender {
      --chat-wallpaper: linear-gradient(135deg,#d9d2f3,#f0eafa);
    }

    .messages {
      background-image: var(--chat-wallpaper, none);
      background-size: cover;
      background-attachment: fixed;
    }

    .bubble img {
      display: block;
      cursor: pointer;
    }

    .gramx-photo-preview {
      max-width: 100%;
      max-height: 320px;
      border-radius: 14px;
      display: block;
    }
  `;

  document.head.append(style);
}

// ==========================================
// AUTH AND PROFILE
// ==========================================

function showApp() {
  $("auth")?.classList.add("hidden");
  $("messenger")?.classList.remove("hidden");
  setText("account", "@" + (profile?.username || ""));
}

function showAuth() {
  $("auth")?.classList.remove("hidden");
  $("messenger")?.classList.add("hidden");
  setText("account", "Не выполнен вход");
}

async function loadProfile() {
  const { data, error } = await supabase
    .from("profiles")
    .select("id,username,display_name")
    .eq("id", user.id)
    .maybeSingle();

  if (error) throw error;

  if (!data) {
    const username = $("username")?.value.trim().toLowerCase();

    if (!/^[a-z0-9_]{3,24}$/.test(username || "")) {
      throw new Error("Username: 3–24 символа, латиница, цифры и _");
    }

    const { data: created, error: createError } = await supabase
      .from("profiles")
      .insert({
        id: user.id,
        username,
        display_name: username
      })
      .select()
      .single();

    if (createError) throw createError;
    profile = created;
  } else {
    profile = data;
  }
}

// ==========================================
// CHAT DATA
// ==========================================

async function getFriendId(conversationId) {
  const { data, error } = await supabase
    .from("conversation_members")
    .select("user_id")
    .eq("conversation_id", conversationId)
    .neq("user_id", user.id)
    .limit(1);

  if (error) throw error;

  return data?.[0]?.user_id || null;
}

async function getLastMessage(conversationId) {
  const { data, error } = await supabase
    .from("messages")
    .select("body,message_type,created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.warn("Last message:", error.message);
  }

  if (!data) return "Открыть переписку";

  if (data.message_type === "image") return "📷 Фотография";
  if (data.message_type === "audio") return "🎙 Голосовое сообщение";

  return data.body || "Сообщение";
}

// ==========================================
// REFRESH CHATS
// ==========================================

async function refreshChats() {
  const list = $("chatList");

  if (!list) {
    console.error("Не найден элемент chatList в index.html");
    notify("Не найден список чатов. Проверь index.html.");
    return;
  }

  const { data: members, error } = await supabase
    .from("conversation_members")
    .select("conversation_id")
    .eq("user_id", user.id);

  if (error) {
    notify("Ошибка загрузки чатов: " + error.message);
    return;
  }

  list.innerHTML = "";

  for (const row of members || []) {
    const id = row.conversation_id;

    try {
      const friendId = await getFriendId(id);
      let title = "Чат";

      if (friendId) {
        const { data: friend, error: friendError } = await supabase
          .from("profiles")
          .select("username,display_name")
          .eq("id", friendId)
          .maybeSingle();

        if (friendError) throw friendError;

        title = friend?.display_name || friend?.username || "Пользователь";
      } else {
        title = "Избранное";
      }

      const preview = await getLastMessage(id);

      const button = document.createElement("button");
      button.type = "button";
      button.className = "chatitem";
      button.dataset.conversation = String(id);
      button.dataset.friend = friendId || "";
      button.dataset.title = title;

      const name = document.createElement("strong");
      name.textContent = title;

      const last = document.createElement("span");
      last.className = "gramx-chat-preview";
      last.textContent = preview;

      button.append(name, last);
      list.append(button);

    } catch (error) {
      console.error("Ошибка создания чата:", error);
    }
  }

  if (!list.children.length) {
    list.innerHTML = '<div class="empty">Пока нет чатов.</div>';
  }
}

// ==========================================
// OPEN CHAT
// ==========================================

async function openConversation(id, title, friendId, button = null) {
  if (!id) {
    notify("Не удалось определить переписку.");
    return;
  }

  activeConversation = id;
  activeFriend = friendId || null;

  if (!activeFriend) {
    try {
      activeFriend = await getFriendId(id);
    } catch (error) {
      console.error(error);
    }
  }

  document.querySelectorAll("#chatList .chatitem").forEach(item => {
    item.classList.remove("active");
  });

  if (button) button.classList.add("active");

  setText("chatTitle", title || "Чат");

  setText(
    "chatSubtitle",
    activeFriend ? "gramX · личный чат" : "Избранное"
  );

  setDisabled("message", false);
  setDisabled("send", false);
  setDisabled("photoButton", false);
  setDisabled("voiceButton", false);
  setDisabled("audioCallButton", !activeFriend);
  setDisabled("videoCallButton", !activeFriend);

  document.querySelector(".layout")?.classList.add("chat-open");

  if (realtimeChannel) {
    await supabase.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }

  await loadMessages();

  realtimeChannel = supabase
    .channel("messages-" + id)
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "messages",
        filter: `conversation_id=eq.${id}`
      },
      async payload => {
        if (activeConversation === id) {
          await renderMessage(payload.new);
        }

        refreshChats();
      }
    )
    .subscribe(status => {
      console.log("[gramX] Chat realtime:", status);
    });
}

function setupChatList() {
  const list = $("chatList");

  if (!list || list.dataset.gramxListener === "true") return;

  list.dataset.gramxListener = "true";

  list.addEventListener("click", async event => {
    const button = event.target.closest(".chatitem");

    if (!button || !list.contains(button)) return;

    event.preventDefault();
    event.stopPropagation();

    const id = button.dataset.conversation;
    const friendId = button.dataset.friend || null;
    const title = button.dataset.title || "Чат";

    try {
      await openConversation(id, title, friendId, button);
    } catch (error) {
      console.error("[gramX] Open chat error:", error);
      notify("Ошибка открытия чата: " + getErrorMessage(error));
    }
  });
}

// ==========================================
// MESSAGES
// ==========================================

async function loadMessages() {
  const container = $("messages");
  if (!container) return;

  container.innerHTML = "";
  loadedMessages = [];

  const conversationId = activeConversation;

  const { data, error } = await supabase
    .from("messages")
    .select("id,sender_id,body,created_at,message_type,media_path")
    .eq("conversation_id", conversationId)
    .order("created_at")
    .limit(100);

  if (error) {
    notify("Не удалось загрузить сообщения: " + error.message);
    return;
  }

  if (activeConversation !== conversationId) return;

  loadedMessages = data || [];

  for (const message of loadedMessages) {
    await renderMessage(message);
  }
}

async function renderMessage(message) {
  if (!$("messages")) return;

  if (
    [...$("messages").children].some(
      element => element.dataset.message === String(message.id)
    )
  ) {
    return;
  }

  const element = document.createElement("div");
  const mine = message.sender_id === user.id;

  element.className = "bubble " + (mine ? "mine outgoing" : "incoming");
  element.dataset.message = String(message.id);

  const type = message.message_type || "text";

  if (
    (type === "image" || type === "audio") &&
    message.media_path
  ) {
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(message.media_path, 3600);

    if (error || !data?.signedUrl) {
      const unavailable = document.createElement("span");
      unavailable.textContent = "Файл недоступен";
      element.append(unavailable);
    } else if (type === "image") {
      const img = document.createElement("img");
      img.src = data.signedUrl;
      img.alt = "Фотография";
      img.className = "gramx-photo-preview";
      img.loading = "lazy";

      img.addEventListener("click", () => {
        const viewer = document.createElement("div");
        viewer.className = "gramx-panel";

        const image = document.createElement("img");
        image.src = data.signedUrl;
        image.style.cssText =
          "max-width:100%;max-height:80vh;border-radius:16px";

        const close = document.createElement("button");
        close.className = "gramx-panel-close";
        close.textContent = "✕";

        const card = document.createElement("div");
        card.style.maxWidth = "95%";
        card.style.maxHeight = "90vh";
        card.append(close, image);

        viewer.append(card);
        viewer.addEventListener("click", () => viewer.remove());
        document.body.append(viewer);
      });

      element.append(img);
    } else {
      createVoicePlayer(element, data.signedUrl);
    }
  } else {
    const text = document.createElement("div");
    text.textContent = message.body || "";
    element.append(text);
  }

  const time = document.createElement("small");
  time.className = "bubble-time";
  time.textContent = formatTime(message.created_at);

  element.append(time);

  $("messages").append(element);
  $("messages").scrollTop = $("messages").scrollHeight;
}

// ==========================================
// VOICE PLAYER
// ==========================================

function createVoicePlayer(container, url) {
  const wrapper = document.createElement("div");
  wrapper.className = "voice-message";

  const audio = document.createElement("audio");
  audio.src = url;
  audio.preload = "metadata";
  audio.className = "voice-hidden-audio";

  const play = document.createElement("button");
  play.className = "voice-play";
  play.type = "button";
  play.textContent = "▶";

  const content = document.createElement("div");
  content.className = "voice-content";

  const wave = document.createElement("div");
  wave.className = "voice-wave";

  for (let i = 0; i < 28; i++) {
    const bar = document.createElement("span");
    const height = 7 + Math.round(
      (Math.sin(i * 1.7) + 1) * 9 + Math.random() * 8
    );

    bar.style.setProperty("--h", `${height}px`);
    wave.append(bar);
  }

  const duration = document.createElement("small");
  duration.className = "voice-duration";
  duration.textContent = "Голосовое сообщение";

  play.addEventListener("click", async () => {
    if (audio.paused) {
      document.querySelectorAll(".voice-hidden-audio").forEach(other => {
        if (other !== audio) {
          other.pause();
          const otherButton =
            other.parentElement?.querySelector(".voice-play");

          if (otherButton) otherButton.textContent = "▶";
        }
      });

      try {
        await audio.play();
        play.textContent = "Ⅱ";
      } catch {
        notify("Не удалось воспроизвести аудио.");
      }
    } else {
      audio.pause();
      play.textContent = "▶";
    }
  });

  audio.onloadedmetadata = () => {
    duration.textContent = formatDuration(audio.duration);
  };

  audio.ontimeupdate = () => {
    const bars = [...wave.children];
    const progress = audio.duration
      ? audio.currentTime / audio.duration
      : 0;

    const playedCount = Math.floor(progress * bars.length);

    bars.forEach((bar, index) => {
      bar.classList.toggle("played", index < playedCount);
    });

    duration.textContent =
      `${formatDuration(audio.currentTime)} / ${formatDuration(audio.duration)}`;
  };

  audio.onended = () => {
    play.textContent = "▶";
    duration.textContent = formatDuration(audio.duration);
    [...wave.children].forEach(bar => bar.classList.remove("played"));
  };

  wave.addEventListener("click", event => {
    if (!Number.isFinite(audio.duration)) return;

    const rect = wave.getBoundingClientRect();

    const progress = Math.max(
      0,
      Math.min(1, (event.clientX - rect.left) / rect.width)
    );

    audio.currentTime = progress * audio.duration;
  });

  content.append(wave, duration);
  wrapper.append(play, content, audio);
  container.append(wrapper);
}

// ==========================================
// NEW CHAT
// ==========================================

function openNewChatPanel() {
  if (!user || !profile) {
    notify("Сначала войди в аккаунт.");
    return;
  }

  openPanel(`
    <h2>Новая переписка</h2>

    <p style="opacity:.65;margin-bottom:14px">
      Введи username пользователя, с которым хочешь общаться.
    </p>

    <form id="gramxNewChatForm">
      <input
        id="gramxNewChatUsername"
        class="gramx-search"
        type="text"
        placeholder="Например: alex123"
        autocomplete="off"
        autocapitalize="none"
        spellcheck="false"
        required
      >

      <button type="submit" style="width:100%;margin:8px 0">
        Начать переписку
      </button>
    </form>
  `);

  const form = $("gramxNewChatForm");
  const input = $("gramxNewChatUsername");

  form?.addEventListener("submit", async event => {
    event.preventDefault();

    const username = input?.value.trim();

    if (!username) {
      notify("Введи username пользователя.");
      return;
    }

    try {
      await startChat(username);
    } catch (error) {
      console.error(error);
      notify("Ошибка: " + getErrorMessage(error));
    }
  });

  setTimeout(() => input?.focus(), 150);
}

async function startChat(usernameOverride = null) {
  if (!user || !profile) {
    notify("Сначала войди в аккаунт.");
    return;
  }

  const username = String(
    usernameOverride ?? $("friend")?.value ?? ""
  ).trim().replace(/^@/, "").toLowerCase();

  if (!username) {
    notify("Введи username пользователя.");
    return;
  }

  if (username === profile.username) {
    notify("Нельзя начать чат с самим собой.");
    return;
  }

  const { data: friend, error } = await supabase
    .from("profiles")
    .select("id,username,display_name")
    .eq("username", username)
    .maybeSingle();

  if (error) {
    notify("Ошибка поиска: " + error.message);
    return;
  }

  if (!friend) {
    notify("Пользователь не найден.");
    return;
  }

  const { data: mine, error: mineError } = await supabase
    .from("conversation_members")
    .select("conversation_id")
    .eq("user_id", user.id);

  if (mineError) {
    notify(mineError.message);
    return;
  }

  for (const row of mine || []) {
    const { data: match, error: matchError } = await supabase
      .from("conversation_members")
      .select("user_id")
      .eq("conversation_id", row.conversation_id)
      .eq("user_id", friend.id)
      .maybeSingle();

    if (matchError) {
      console.warn(matchError);
      continue;
    }

    if (match) {
      await refreshChats();

      if ($("friend")) $("friend").value = "";

      closePanel();

      const button = [...document.querySelectorAll(
        "#chatList .chatitem"
      )].find(item =>
        item.dataset.conversation === String(row.conversation_id)
      );

      await openConversation(
        row.conversation_id,
        friend.display_name || friend.username,
        friend.id,
        button || null
      );

      notify("Переписка открыта.");
      return;
    }
  }

  const { data: conversation, error: conversationError } =
    await supabase
      .from("conversations")
      .insert({ created_by: user.id })
      .select()
      .single();

  if (conversationError) {
    notify("Не удалось создать чат: " + conversationError.message);
    return;
  }

  const { error: memberError } = await supabase
    .from("conversation_members")
    .insert([
      {
        conversation_id: conversation.id,
        user_id: user.id
      },
      {
        conversation_id: conversation.id,
        user_id: friend.id
      }
    ]);

  if (memberError) {
    notify("Ошибка добавления участников: " + memberError.message);
    return;
  }

  await refreshChats();

  if ($("friend")) $("friend").value = "";

  closePanel();

  const button = [...document.querySelectorAll(
    "#chatList .chatitem"
  )].find(item =>
    item.dataset.conversation === String(conversation.id)
  );

  await openConversation(
    conversation.id,
    friend.display_name || friend.username,
    friend.id,
    button || null
  );

  notify("Новая переписка создана!");
}

// ==========================================
// SEND TEXT
// ==========================================

async function sendMessage(event) {
  event?.preventDefault();

  const body = $("message")?.value.trim();

  if (!activeConversation) {
    notify("Сначала открой чат.");
    return;
  }

  if (!body) return;

  setDisabled("send", true);

  const { error } = await supabase.from("messages").insert({
    conversation_id: activeConversation,
    sender_id: user.id,
    body,
    message_type: "text"
  });

  setDisabled("send", false);

  if (error) {
    notify("Ошибка отправки: " + error.message);
    return;
  }

  $("message").value = "";
}

// ==========================================
// PHOTO AND AUDIO UPLOAD
// ==========================================

async function uploadMedia(file, type) {
  if (!activeConversation) {
    notify("Сначала открой чат.");
    return;
  }

  if (!file || sendingMedia) return;

  if (type === "image" && !file.type.startsWith("image/")) {
    notify("Выбери изображение.");
    return;
  }

  if (type === "audio" && !file.type.startsWith("audio/")) {
    notify("Неподдерживаемый аудиоформат.");
    return;
  }

  if (file.size > 10 * 1024 * 1024) {
    notify("Максимальный размер файла — 10 МБ.");
    return;
  }

  sendingMedia = true;

  const conversationId = activeConversation;
  const path =
    `${conversationId}/${user.id}/${crypto.randomUUID()}`;

  notify("Загружаю файл...");

  try {
    const { error: uploadError } = await supabase.storage
      .from(BUCKET)
      .upload(path, file, {
        contentType: file.type,
        upsert: false
      });

    if (uploadError) throw uploadError;

    const { error } = await supabase.from("messages").insert({
      conversation_id: conversationId,
      sender_id: user.id,
      body: "",
      message_type: type,
      media_path: path
    });

    if (error) {
      await supabase.storage.from(BUCKET).remove([path]);
      throw error;
    }

    notify(type === "image"
      ? "Фотография отправлена!"
      : "Голосовое отправлено!");

  } catch (error) {
    notify("Ошибка отправки: " + getErrorMessage(error));
  } finally {
    sendingMedia = false;
  }
}

function choosePhoto() {
  $("photoInput")?.click();
}

// ==========================================
// VOICE RECORDING
// ==========================================

function resetRecordingButton() {
  const button = $("voiceButton");
  if (!button) return;

  button.textContent = "🎙 Голос";
  button.classList.remove("recording");
  button.disabled = false;
}

async function startRecording() {
  if (!activeConversation) {
    notify("Сначала открой чат.");
    return;
  }

  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    notify("Запись не поддерживается этим браузером.");
    return;
  }

  try {
    recordingStream = await navigator.mediaDevices.getUserMedia({
      audio: true
    });

    audioChunks = [];

    let options = {};

    if (MediaRecorder.isTypeSupported("audio/mp4")) {
      options.mimeType = "audio/mp4";
    } else if (MediaRecorder.isTypeSupported("audio/webm")) {
      options.mimeType = "audio/webm";
    }

    const currentRecorder = new MediaRecorder(recordingStream, options);
    recorder = currentRecorder;

    currentRecorder.ondataavailable = event => {
      if (event.data?.size) audioChunks.push(event.data);
    };

    currentRecorder.onerror = event => {
      notify(
        "Ошибка записи: " +
        (event.error?.message || "неизвестная ошибка")
      );
    };

    currentRecorder.onstop = async () => {
      const mimeType =
        currentRecorder.mimeType ||
        audioChunks[0]?.type ||
        "audio/mp4";

      const blob = new Blob(audioChunks, { type: mimeType });

      recordingStream?.getTracks().forEach(track => track.stop());
      recordingStream = null;
      recorder = null;

      audioChunks = [];

      resetRecordingButton();

      if (!blob.size) {
        notify("Аудиоданные не получены.");
        return;
      }

      const extension = mimeType.includes("webm") ? "webm" : "m4a";

      const file = new File(
        [blob],
        `voice-${Date.now()}.${extension}`,
        { type: mimeType }
      );

      await uploadMedia(file, "audio");
    };

    currentRecorder.start(1000);

    const button = $("voiceButton");

    if (button) {
      button.textContent = "■ Стоп";
      button.classList.add("recording");
    }

    notify("Идёт запись. Нажми ещё раз, чтобы отправить.");

  } catch (error) {
    recordingStream?.getTracks().forEach(track => track.stop());
    recordingStream = null;
    recorder = null;

    resetRecordingButton();
    notify("Ошибка микрофона: " + getErrorMessage(error));
  }
}

function stopRecording() {
  if (recorder?.state === "recording") {
    setDisabled("voiceButton", true);
    setText("voiceButton", "Обработка...");
    recorder.stop();
  }
}

// ==========================================
// CALL UI
// ==========================================

function ensureCallLabels() {
  const incomingCard = document.querySelector(".call-card");

  if (incomingCard && !$("incomingName")) {
    const name = document.createElement("div");
    name.id = "incomingName";
    name.textContent = "Пользователь";
    incomingCard.append(name);
  }

  if (incomingCard && !$("incomingType")) {
    const type = document.createElement("div");
    type.id = "incomingType";
    type.textContent = "Входящий звонок";
    incomingCard.append(type);
  }

  const active = document.querySelector(".active-call");

  if (active && !$("callName")) {
    const name = document.createElement("div");
    name.id = "callName";
    active.prepend(name);
  }

  if (active && !$("callTypeLabel")) {
    const type = document.createElement("div");
    type.id = "callTypeLabel";
    active.prepend(type);
  }

  if (active && !$("videoPlaceholder")) {
    const placeholder = document.createElement("div");
    placeholder.id = "videoPlaceholder";
    placeholder.className = "video-placeholder";
    placeholder.textContent = "Ожидание видео...";
    active.append(placeholder);
  }
}

function showIncoming(call) {
  incomingCall = call;

  setText("incomingName", call.callerName || "Пользователь");

  setText(
    "incomingType",
    call.mode === "video"
      ? "Входящий видеозвонок"
      : "Входящий аудиозвонок"
  );

  $("incomingOverlay")?.classList.remove("hidden");
}

function hideIncoming() {
  $("incomingOverlay")?.classList.add("hidden");
}

function showCallScreen(name, mode) {
  setText("callName", name || "Пользователь");

  setText(
    "callTypeLabel",
    mode === "video" ? "Видеозвонок" : "Аудиозвонок"
  );

  setText("callTitle", name || "Звонок");
  setText("callStatus", "Соединение...");

  $("callOverlay")?.classList.remove("hidden");
}

function setCallStatus(message) {
  setText("callStatus", message);
}

// ==========================================
// CALL SIGNALING
// ==========================================

async function sendSignal(type, payload = null) {
  if (!currentCall?.recipientId) {
    throw new Error("Не найден собеседник для звонка.");
  }

  const { error } = await supabase.from("call_signals").insert({
    call_id: currentCall.id,
    conversation_id: currentCall.conversationId,
    sender_id: user.id,
    recipient_id: currentCall.recipientId,
    signal_type: type,
    payload
  });

  if (error) throw error;
}

async function flushOutgoingCandidates() {
  signalingReady = true;

  const candidates = [...outgoingCandidates];
  outgoingCandidates = [];

  for (const candidate of candidates) {
    await sendSignal("ice", candidate);
  }
}

async function getMedia(mode) {
  return navigator.mediaDevices.getUserMedia({
    audio: true,
    video: mode === "video" ? { facingMode } : false
  });
}

function createPeer() {
  peer = new RTCPeerConnection({
    iceServers: ICE_SERVERS,
    iceCandidatePoolSize: 0,
    iceTransportPolicy: "all"
  });

  remoteStream = new MediaStream();

  if ($("remoteVideo")) $("remoteVideo").srcObject = remoteStream;
  if ($("remoteAudio")) $("remoteAudio").srcObject = remoteStream;

  peer.oniceconnectionstatechange = () => {
    if (!peer) return;

    const state = peer.iceConnectionState;

    if (state === "checking") {
      setCallStatus("Проверяем сетевое соединение...");
    } else if (state === "connected" || state === "completed") {
      setCallStatus("На связи");
    } else if (state === "disconnected") {
      setCallStatus("Сеть нестабильна...");
    } else if (state === "failed") {
      setCallStatus("Не удалось соединиться. Возможно, нужен TURN-сервер.");
    }
  };

  peer.onicecandidate = event => {
    if (!event.candidate) return;

    const candidate = event.candidate.toJSON();

    if (signalingReady) {
      sendSignal("ice", candidate).catch(error => {
        notify("Ошибка ICE: " + error.message);
      });
    } else {
      outgoingCandidates.push(candidate);
    }
  };

  peer.ontrack = event => {
    const tracks = event.streams[0]?.getTracks() || [event.track];

    tracks.forEach(track => {
      if (!remoteStream.getTracks().some(t => t.id === track.id)) {
        remoteStream.addTrack(track);
      }
    });

    $("remoteVideo")?.play().catch(() => {});
    $("remoteAudio")?.play().catch(() => {});

    $("videoPlaceholder")?.classList.add("hidden");
    setCallStatus("На связи");
  };

  peer.onconnectionstatechange = () => {
    if (!peer) return;

    if (peer.connectionState === "connected") {
      setCallStatus("На связи");
    } else if (peer.connectionState === "failed") {
      setCallStatus("Не удалось установить связь. Проверьте сеть и TURN.");
    }
  };

  localStream.getTracks().forEach(track => {
    peer.addTrack(track, localStream);
  });

  if ($("localVideo")) {
    $("localVideo").srcObject =
      callMode === "video" ? localStream : null;
  }

  $("videoPlaceholder")?.classList.toggle(
    "hidden",
    callMode === "video"
  );
}

async function addPendingCandidates() {
  if (!peer?.remoteDescription) return;

  const candidates = [...pendingCandidates];
  pendingCandidates = [];

  for (const candidate of candidates) {
    try {
      await peer.addIceCandidate(new RTCIceCandidate(candidate));
    } catch (error) {
      console.warn("Candidate rejected:", error);
    }
  }
}

async function handleSignal(signal) {
  if (!signal || signal.sender_id === user.id) return;

  if (signal.signal_type === "offer") {
    if (currentCall || incomingCall) return;

    const { data: sender } = await supabase
      .from("profiles")
      .select("username")
      .eq("id", signal.sender_id)
      .maybeSingle();

    showIncoming({
      id: signal.call_id,
      conversationId: signal.conversation_id,
      callerId: signal.sender_id,
      callerName: sender?.username || "Пользователь",
      mode: signal.payload?.mode || "audio",
      offer: signal.payload?.sdp
    });

    return;
  }

  if (signal.signal_type === "ice") {
    if (currentCall && signal.call_id === currentCall.id) {
      if (peer?.remoteDescription) {
        try {
          await peer.addIceCandidate(
            new RTCIceCandidate(signal.payload)
          );
        } catch (error) {
          console.warn("ICE add error:", error);
        }
      } else {
        pendingCandidates.push(signal.payload);
      }
    }

    return;
  }

  if (!currentCall || signal.call_id !== currentCall.id) return;

  if (signal.signal_type === "answer" && isCaller) {
    await peer.setRemoteDescription(
      new RTCSessionDescription(signal.payload.sdp)
    );

    await addPendingCandidates();
    setCallStatus("Проверяем сетевое соединение...");
  }

  if (
    signal.signal_type === "hangup" ||
    signal.signal_type === "reject"
  ) {
    notify(
      signal.signal_type === "reject"
        ? "Звонок отклонён."
        : "Собеседник завершил звонок."
    );

    await cleanupCall(false);
  }
}

async function startSignalListener() {
  if (signalChannel) {
    await supabase.removeChannel(signalChannel);
    signalChannel = null;
  }

  signalChannel = supabase
    .channel("calls-for-" + user.id)
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "call_signals",
        filter: `recipient_id=eq.${user.id}`
      },
      event => {
        handleSignal(event.new).catch(error => {
          notify("Ошибка звонка: " + error.message);
          console.error(error);
        });
      }
    )
    .subscribe();
}

// ==========================================
// START / ACCEPT / DECLINE CALL
// ==========================================

async function startCall(mode) {
  if (!activeConversation || !activeFriend) {
    notify("Сначала открой переписку с пользователем.");
    return;
  }

  if (currentCall || incomingCall) {
    notify("Уже есть активный звонок.");
    return;
  }

  if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
    notify("Звонки не поддерживаются в этом браузере.");
    return;
  }

  callMode = mode;
  isCaller = true;

  pendingCandidates = [];
  outgoingCandidates = [];
  signalingReady = false;

  currentCall = {
    id: crypto.randomUUID(),
    conversationId: activeConversation,
    recipientId: activeFriend,
    name: $("chatTitle")?.textContent || "Пользователь"
  };

  try {
    showCallScreen(currentCall.name, mode);
    setCallStatus("Запрашиваем доступ к микрофону...");

    localStream = await getMedia(mode);
    createPeer();

    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);

    await sendSignal("offer", {
      sdp: peer.localDescription,
      mode,
      callerName: profile.username
    });

    await flushOutgoingCandidates();

    setCallStatus("Вызов отправлен. Ожидаем ответа...");
    addCallHistory(currentCall.name, mode, "Исходящий");

  } catch (error) {
    notify("Не удалось начать звонок: " + error.message);
    await cleanupCall(false);
  }
}

async function acceptCall() {
  if (!incomingCall || currentCall) return;

  const call = incomingCall;
  hideIncoming();

  currentCall = {
    id: call.id,
    conversationId: call.conversationId,
    recipientId: call.callerId,
    name: call.callerName
  };

  callMode = call.mode;
  isCaller = false;

  pendingCandidates = [];
  outgoingCandidates = [];
  signalingReady = false;

  try {
    showCallScreen(call.callerName, call.mode);
    setCallStatus("Подключаем микрофон и камеру...");

    localStream = await getMedia(call.mode);
    createPeer();

    await peer.setRemoteDescription(
      new RTCSessionDescription(call.offer)
    );

    await addPendingCandidates();

    const answer = await peer.createAnswer();
    await peer.setLocalDescription(answer);

    await sendSignal("answer", {
      sdp: peer.localDescription
    });

    await flushOutgoingCandidates();

    setCallStatus("Проверяем сетевое соединение...");
    incomingCall = null;

    addCallHistory(call.callerName, call.mode, "Входящий");

  } catch (error) {
    notify("Не удалось принять звонок: " + error.message);
    await cleanupCall(false);
  }
}

async function declineCall() {
  if (!incomingCall) return;

  const call = incomingCall;
  incomingCall = null;

  hideIncoming();

  const { error } = await supabase.from("call_signals").insert({
    call_id: call.id,
    conversation_id: call.conversationId,
    sender_id: user.id,
    recipient_id: call.callerId,
    signal_type: "reject",
    payload: null
  });

  if (error) notify(error.message);
}

// ==========================================
// CALL CONTROLS
// ==========================================

async function cleanupCall(sendHangup = true) {
  const oldCall = currentCall;

  if (sendHangup && oldCall) {
    const { error } = await supabase.from("call_signals").insert({
      call_id: oldCall.id,
      conversation_id: oldCall.conversationId,
      sender_id: user.id,
      recipient_id: oldCall.recipientId,
      signal_type: "hangup",
      payload: null
    });

    if (error) console.warn("Hangup:", error.message);
  }

  currentCall = null;
  incomingCall = null;

  pendingCandidates = [];
  outgoingCandidates = [];
  signalingReady = false;

  if (peer) {
    peer.ontrack = null;
    peer.onicecandidate = null;
    peer.close();
    peer = null;
  }

  localStream?.getTracks().forEach(track => track.stop());
  remoteStream?.getTracks().forEach(track => track.stop());

  localStream = null;
  remoteStream = null;

  if ($("localVideo")) $("localVideo").srcObject = null;
  if ($("remoteVideo")) $("remoteVideo").srcObject = null;
  if ($("remoteAudio")) $("remoteAudio").srcObject = null;

  $("callOverlay")?.classList.add("hidden");
  $("incomingOverlay")?.classList.add("hidden");
  $("videoPlaceholder")?.classList.remove("hidden");

  muted = false;
  cameraOff = false;

  setText("muteButton", "🎙 Микрофон");
  setText("cameraButton", "📷 Камера");
}

function toggleMute() {
  if (!localStream) return;

  muted = !muted;

  localStream.getAudioTracks().forEach(track => {
    track.enabled = !muted;
  });

  setText(
    "muteButton",
    muted ? "🔇 Включить звук" : "🎙 Микрофон"
  );
}

function toggleCamera() {
  if (!localStream) return;

  const tracks = localStream.getVideoTracks();

  if (!tracks.length) {
    notify("Это аудиозвонок.");
    return;
  }

  cameraOff = !cameraOff;

  tracks.forEach(track => {
    track.enabled = !cameraOff;
  });

  setText(
    "cameraButton",
    cameraOff ? "📷 Включить камеру" : "📷 Камера"
  );
}

async function switchCamera() {
  if (!localStream || callMode !== "video") {
    notify("Переключение доступно в видеозвонке.");
    return;
  }

  const oldTrack = localStream.getVideoTracks()[0];
  facingMode = facingMode === "user" ? "environment" : "user";

  try {
    const newStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode }
    });

    const newTrack = newStream.getVideoTracks()[0];
    const sender = peer?.getSenders().find(
      item => item.track?.kind === "video"
    );

    if (sender) await sender.replaceTrack(newTrack);

    if (oldTrack) {
      localStream.removeTrack(oldTrack);
      oldTrack.stop();
    }

    localStream.addTrack(newTrack);

    if ($("localVideo")) {
      $("localVideo").srcObject = localStream;
      $("localVideo").play().catch(() => {});
    }

  } catch (error) {
    facingMode = facingMode === "user" ? "environment" : "user";
    notify("Не удалось переключить камеру: " + error.message);
  }
}

// ==========================================
// CALL HISTORY
// ==========================================

function addCallHistory(name, mode, direction) {
  callHistory.unshift({
    name,
    mode,
    direction,
    date: new Date().toISOString()
  });

  callHistory = callHistory.slice(0, 50);

  try {
    localStorage.setItem("gramx_calls", JSON.stringify(callHistory));
  } catch (error) {
    console.warn(error);
  }
}

// ==========================================
// PANELS
// ==========================================

function closePanel() {
  $("gramxPanel")?.remove();
}

function openPanel(content) {
  closePanel();

  const panel = document.createElement("div");
  panel.className = "gramx-panel";
  panel.id = "gramxPanel";

  panel.innerHTML = `
    <div class="gramx-panel-card">
      <button class="gramx-panel-close" id="gramxPanelClose">✕</button>
      ${content}
    </div>
  `;

  panel.addEventListener("click", event => {
    if (event.target === panel) closePanel();
  });

  document.body.append(panel);

  $("gramxPanelClose").onclick = closePanel;
}

// ==========================================
// SEARCH
// ==========================================

function openSearchPanel() {
  if (!activeConversation) {
    notify("Сначала открой чат.");
    return;
  }

  openPanel(`
    <h2>Поиск по чату</h2>
    <input id="gramxSearchInput"
      class="gramx-search"
      placeholder="Введите текст сообщения...">
    <div id="gramxSearchResults" class="gramx-empty">
      Поиск по последним 100 сообщениям
    </div>
  `);

  const input = $("gramxSearchInput");
  const results = $("gramxSearchResults");

  input?.addEventListener("input", () => {
    const query = input.value.trim().toLowerCase();

    if (!query) {
      results.textContent = "Введите запрос";
      return;
    }

    const found = loadedMessages.filter(message =>
      (message.body || "").toLowerCase().includes(query)
    );

    if (!found.length) {
      results.textContent = "Ничего не найдено";
      return;
    }

    results.innerHTML = found.map(message => `
      <div class="gramx-call-entry">
        <strong>${escapeText(message.body || "Вложение")}</strong>
        <div>${escapeText(formatTime(message.created_at))}</div>
      </div>
    `).join("");
  });

  input?.focus();
}

// ==========================================
// NAVIGATION
// ==========================================

function showCallsTab() {
  const html = callHistory.length
    ? callHistory.map(call => `
        <div class="gramx-call-entry">
          <strong>${escapeText(call.name)}</strong>
          <div>
            ${call.mode === "video" ? "📹 Видеозвонок" : "📞 Аудиозвонок"}
            · ${escapeText(call.direction)}
          </div>
          <small>${escapeText(new Date(call.date).toLocaleString())}</small>
        </div>
      `).join("")
    : '<div class="gramx-empty">История звонков пока пуста.</div>';

  openPanel(`
    <h2>Звонки</h2>
    ${html}
    <button class="secondary" id="clearCallHistory">Очистить историю</button>
  `);

  $("clearCallHistory")?.addEventListener("click", () => {
    callHistory = [];
    localStorage.removeItem("gramx_calls");
    showCallsTab();
  });
}

async function showContactsTab() {
  const { data, error } = await supabase
    .from("conversation_members")
    .select("conversation_id")
    .eq("user_id", user.id);

  if (error) {
    notify(error.message);
    return;
  }

  const contacts = [];

  for (const row of data || []) {
    const friendId = await getFriendId(row.conversation_id).catch(() => null);
    if (!friendId) continue;

    const { data: friend } = await supabase
      .from("profiles")
      .select("username,display_name")
      .eq("id", friendId)
      .maybeSingle();

    if (friend) {
      contacts.push({
        id: friendId,
        name: friend.display_name || friend.username,
        username: friend.username
      });
    }
  }

  const unique = [...new Map(
    contacts.map(contact => [contact.id, contact])
  ).values()];

  openPanel(`
    <h2>Контакты</h2>
    ${
      unique.length
        ? unique.map(contact => `
            <div class="gramx-call-entry">
              <strong>${escapeText(contact.name)}</strong>
              <div>@${escapeText(contact.username)}</div>
            </div>
          `).join("")
        : '<div class="gramx-empty">Контактов пока нет.</div>'
    }
  `);
}

// ==========================================
// WALLPAPER AND SETTINGS
// ==========================================

function applyWallpaper(name) {
  const messages = $("messages");
  if (!messages) return;

  const classes = [
    "gramx-wallpaper-purple",
    "gramx-wallpaper-blue",
    "gramx-wallpaper-night",
    "gramx-wallpaper-lavender"
  ];

  messages.classList.remove(...classes);

  const className = {
    purple: "gramx-wallpaper-purple",
    blue: "gramx-wallpaper-blue",
    night: "gramx-wallpaper-night",
    lavender: "gramx-wallpaper-lavender"
  }[name];

  if (className) messages.classList.add(className);

  try {
    localStorage.setItem("gramx_wallpaper", name);
  } catch {}
}

function showSettingsTab() {
  openPanel(`
    <h2>Настройки</h2>

    <div class="gramx-setting-row">
      <label>Оформление чата</label>
      <button data-wallpaper="purple">Purple Night</button>
      <button data-wallpaper="blue">Deep Blue</button>
      <button data-wallpaper="night">Midnight</button>
      <button data-wallpaper="lavender">Lavender</button>
      <button class="secondary" id="resetWallpaper">Сбросить</button>
    </div>

    <div class="gramx-setting-row">
      <label>Аккаунт</label>
      <div>@${escapeText(profile?.username || "")}</div>
    </div>

    <div class="gramx-setting-row">
      <label>Поиск</label>
      <button id="settingsSearch">Найти сообщение</button>
    </div>

    <div class="gramx-setting-row">
      <label>Информация</label>
      <div>gramX · версия 1.1</div>
      <small>Настройки оформления сохраняются на этом устройстве.</small>
    </div>
  `);

  document.querySelectorAll("[data-wallpaper]").forEach(button => {
    button.addEventListener("click", () => {
      applyWallpaper(button.dataset.wallpaper);
      notify("Оформление изменено.");
    });
  });

  $("resetWallpaper")?.addEventListener("click", () => {
    applyWallpaper("");
    notify("Оформление сброшено.");
  });

  $("settingsSearch")?.addEventListener("click", () => {
    closePanel();
    openSearchPanel();
  });
}

function setupNavigation() {
  document.querySelectorAll(".nav-item").forEach(button => {
    if (button.dataset.gramxListener === "true") return;

    button.dataset.gramxListener = "true";

    button.addEventListener("click", () => {
      const tab = button.dataset.tab;

      document.querySelectorAll(".nav-item").forEach(item => {
        item.classList.remove("active");
      });

      button.classList.add("active");

      if (tab === "chats") {
        closePanel();
        return;
      }

      if (tab === "calls") showCallsTab();
      if (tab === "contacts") showContactsTab();
      if (tab === "settings") showSettingsTab();
    });
  });
}

// ==========================================
// CHAT SEARCH BUTTON
// ==========================================

function addChatSearchButton() {
  const header =
    document.querySelector(".conversation header") ||
    document.querySelector(".conversation .chat-header");

  if (!header || $("gramxSearchButton")) return;

  const button = document.createElement("button");
  button.id = "gramxSearchButton";
  button.type = "button";
  button.textContent = "⌕";
  button.title = "Поиск по чату";

  button.style.cssText = `
    border:0;
    border-radius:50%;
    width:38px;
    height:38px;
    cursor:pointer;
    font-size:22px;
    background:rgba(120,130,145,.13);
    color:inherit;
    margin-left:8px;
  `;

  button.addEventListener("click", openSearchPanel);
  header.append(button);
}

// ==========================================
// AUTH EVENTS
// ==========================================

function setupAuth() {
  $("signup")?.addEventListener("click", async () => {
    const email = $("email")?.value.trim();
    const password = $("password")?.value;

    if (!email || !password) {
      notify("Введи почту и пароль.");
      return;
    }

    const { error } = await supabase.auth.signUp({
      email,
      password
    });

    if (error) {
      notify(error.message);
    } else {
      notify("Аккаунт создан. Теперь войди.");
    }
  });

  $("login")?.addEventListener("click", async () => {
    const { error } = await supabase.auth.signInWithPassword({
      email: $("email")?.value.trim(),
      password: $("password")?.value
    });

    if (error) notify(error.message);
  });

  $("logout")?.addEventListener("click", async () => {
    await cleanupCall(false);

    if (realtimeChannel) {
      await supabase.removeChannel(realtimeChannel);
      realtimeChannel = null;
    }

    if (signalChannel) {
      await supabase.removeChannel(signalChannel);
      signalChannel = null;
    }

    await supabase.auth.signOut();
  });
}

// ==========================================
// BUTTON EVENTS
// ==========================================

function setupButtons() {
  const newChatButton =
    document.querySelector('button[title="Новый чат"]') ||
    document.querySelector(".sidehead .round-button");

  if (
    newChatButton &&
    newChatButton.dataset.gramxNewChat !== "true"
  ) {
    newChatButton.dataset.gramxNewChat = "true";

    newChatButton.addEventListener("click", event => {
      event.preventDefault();
      openNewChatPanel();
    });
  }

  $("startChat")?.addEventListener("click", event => {
    event.preventDefault();
    startChat().catch(error => {
      console.error(error);
      notify("Ошибка создания чата: " + getErrorMessage(error));
    });
  });

  $("sendForm")?.addEventListener("submit", sendMessage);

  $("photoButton")?.addEventListener("click", choosePhoto);

  $("photoInput")?.addEventListener("change", async event => {
    const file = event.target.files?.[0];

    if (file) await uploadMedia(file, "image");

    event.target.value = "";
  });

  $("voiceButton")?.addEventListener("click", () => {
    if (recorder?.state === "recording") {
      stopRecording();
    } else if (!recorder) {
      startRecording();
    }
  });

  $("audioCallButton")?.addEventListener("click", () => {
    startCall("audio");
  });

  $("videoCallButton")?.addEventListener("click", () => {
    startCall("video");
  });

  $("acceptButton")?.addEventListener("click", acceptCall);
  $("declineButton")?.addEventListener("click", declineCall);

  $("hangupButton")?.addEventListener("click", () => {
    cleanupCall(true);
  });

  $("closeCallButton")?.addEventListener("click", () => {
    notify("Чтобы завершить звонок, нажми «Завершить».");
  });

  $("muteButton")?.addEventListener("click", toggleMute);
  $("cameraButton")?.addEventListener("click", toggleCamera);
  $("switchCameraButton")?.addEventListener("click", switchCamera);
}

// ==========================================
// AUTH STATE
// ==========================================

async function handleSession(session) {
  if (!session) {
    user = null;
    profile = null;
    activeFriend = null;
    activeConversation = null;
    loadedMessages = [];

    if (signalChannel) {
      await supabase.removeChannel(signalChannel);
      signalChannel = null;
    }

    if (realtimeChannel) {
      await supabase.removeChannel(realtimeChannel);
      realtimeChannel = null;
    }

    showAuth();
    return;
  }

  user = session.user;

  try {
    await loadProfile();

    showApp();

    setupChatList();

    await refreshChats();
    await startSignalListener();

  } catch (error) {
    console.error("[gramX] Session error:", error);
    notify(getErrorMessage(error));
  }
}

// ==========================================
// gramX AI — GEMINI CHAT
// ==========================================

// ==========================================
// gramX AI — VOICE ASSISTANT
// ==========================================

let aiHistory = [];
let aiSelectedAttachments = [];
let aiBusy = false;
let aiStorageKey = null;

let aiMediaRecorder = null;
let aiAudioChunks = [];
let aiRecordingStream = null;
let aiRecordingTimer = null;
let aiRecording = false;
let aiDiscardRecording = false;

// ==========================================
// STYLES
// ==========================================

function installAIStyles() {
  if ($("gramx-ai-styles")) return;

  const style = document.createElement("style");
  style.id = "gramx-ai-styles";

  style.textContent = `
    #gramx-ai-window {
      position: fixed;
      inset: 0;
      z-index: 99999;
      background: rgba(0,0,0,.65);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }

    .gramx-ai-panel {
      width: 100%;
      max-width: 650px;
      height: 85vh;
      max-height: 800px;
      background: #171522;
      border: 1px solid #393348;
      border-radius: 20px;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      color: white;
      font-family: inherit;
      box-shadow: 0 20px 70px rgba(0,0,0,.35);
    }

    .gramx-ai-header {
      padding: 17px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid #393348;
      gap: 10px;
    }

    .gramx-ai-title {
      display: flex;
      align-items: center;
      gap: 9px;
      font-size: 17px;
      font-weight: 700;
    }

    .gramx-ai-title span {
      color: #b58aff;
      font-size: 22px;
    }

    .gramx-ai-header-actions {
      display: flex;
      gap: 7px;
    }

    .gramx-ai-messages {
      flex: 1;
      overflow-y: auto;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .gramx-ai-message {
      max-width: 85%;
      padding: 12px 15px;
      border-radius: 15px;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      line-height: 1.5;
      font-size: 14px;
    }

    .gramx-ai-user {
      align-self: flex-end;
      background: #7650bd;
      border-bottom-right-radius: 5px;
    }

    .gramx-ai-model {
      align-self: flex-start;
      background: #292536;
      border-bottom-left-radius: 5px;
    }

     .gramx-ai-footer {
  display: flex;
  gap: 8px;
  padding: 12px;
  border-top: 1px solid #393348;
  align-items: flex-end;
}

.gramx-ai-footer textarea {
  flex: 1;
  min-width: 0;
  resize: none;
  min-height: 44px;
  max-height: 110px;
  border: 1px solid #484052;
  border-radius: 12px;
  padding: 12px;
  background: #24202f;
  color: white;
  font: inherit;
  outline: none;
}

.gramx-ai-footer textarea:focus {
  border-color: #9a72e4;
}

.gramx-ai-footer button,
.gramx-ai-header button {
  border: 0;
  border-radius: 12px;
  padding: 10px 15px;
  background: #8758d5;
  color: white;
  cursor: pointer;
  font: inherit;
}

.gramx-ai-header button {
  background: #302b3d;
  font-size: 12px;
}

.gramx-ai-footer button:disabled {
  opacity: .5;
  cursor: not-allowed;
}
  #gramx-ai-attach {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 44px;
  width: 44px;
  height: 44px;
  padding: 0;
  font-size: 22px;
  background: #302b3d;
  border: 1px solid #625477;
  border-radius: 12px;
  color: white;
  cursor: pointer;
}

#gramx-ai-attach:hover {
  background: #493967;
}

#gramx-ai-file-input {
  display: none;
}

    .gramx-ai-mic {
      min-width: 46px;
      min-height: 44px;
      font-size: 19px !important;
      background: #302b3d !important;
    }

    .gramx-ai-mic.recording {
      background: #c43d58 !important;
      animation: gramxMicPulse 1s infinite;
    }

    .gramx-ai-speak {
      display: block;
      margin-top: 9px;
      padding: 6px 10px;
      border: 0;
      border-radius: 9px;
      background: #403650;
      color: #e5d6ff;
      cursor: pointer;
      font-size: 12px;
    }

    .gramx-ai-speak:hover {
      background: #594474;
    }

    .gramx-ai-status {
      padding: 5px 12px;
      color: #c7a9ff;
      font-size: 12px;
      min-height: 20px;
    }

    .gramx-ai-welcome {
      text-align: center;
      margin: auto;
      max-width: 330px;
      color: #c9c0d8;
      line-height: 1.6;
    }

    .gramx-ai-welcome strong {
      display: block;
      font-size: 23px;
      margin-bottom: 8px;
      color: white;
    }

    .gramx-ai-error {
      color: #ffb6b6;
      background: #3a222b;
    }

    @keyframes gramxMicPulse {
      0% { opacity: 1; }
      50% { opacity: .55; }
      100% { opacity: 1; }
    }

    @media(max-width: 600px) {
      #gramx-ai-window {
        padding: 0;
      }

      .gramx-ai-panel {
        width: 100%;
        height: 100%;
        max-height: none;
        border-radius: 0;
      }

      .gramx-ai-message {
        max-width: 90%;
      }
    }
  `;

  document.head.appendChild(style);
}

// ==========================================
// SETUP AI BUTTON
// ==========================================

function setupAI() {
  if ($("gramx-ai-button")) return;

  const header = document.querySelector(".sidehead");

  if (!header) {
    console.warn("[gramX AI] Не найден .sidehead");
    return;
  }

  installAIStyles();

  const button = document.createElement("button");

  button.id = "gramx-ai-button";
  button.type = "button";
  button.className = "round-button";
  button.textContent = "✦ AI";
  button.title = "Открыть gramX AI";

  button.style.cssText = `
    margin-left: 8px;
    padding: 8px 13px;
    border-radius: 12px;
    border: 0;
    background: #8758d5;
    color: white;
    font-weight: 700;
    cursor: pointer;
  `;

  button.addEventListener("click", openAIChat);

  header.appendChild(button);
}

// ==========================================
// HISTORY
// ==========================================

function loadAIHistory() {
  if (!aiStorageKey) {
    aiHistory = [];
    return;
  }

  try {
    const saved = JSON.parse(
      localStorage.getItem(aiStorageKey) || "[]"
    );

    aiHistory = Array.isArray(saved)
      ? saved.filter(item =>
          item &&
          ["user", "model"].includes(item.role) &&
          typeof item.content === "string"
        )
      : [];

  } catch {
    aiHistory = [];
  }
}

function saveAIHistory() {
  if (!aiStorageKey) return;

  try {
    localStorage.setItem(
      aiStorageKey,
      JSON.stringify(aiHistory.slice(-100))
    );
  } catch (error) {
    console.warn(
      "[gramX AI] Не удалось сохранить историю:",
      error
    );
  }
}

// ==========================================
// TEXT TO SPEECH
// ==========================================

function speakAIText(text, button = null) {
  if (!("speechSynthesis" in window)) {
    notify("Озвучивание не поддерживается этим браузером.");
    return;
  }

  window.speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(
    String(text)
  );

  utterance.lang = "ru-RU";
  utterance.rate = 1;
  utterance.pitch = 1;

  if (button) {
    button.textContent = "⏳ Озвучивание...";

    utterance.onend = () => {
      button.textContent = "🔊 Озвучить";
    };

    utterance.onerror = () => {
      button.textContent = "🔊 Озвучить";
    };
  }

  window.speechSynthesis.speak(utterance);
}

// ==========================================
// RENDER HISTORY
// ==========================================

function renderAIHistory() {
  const messages = $("gramx-ai-messages");

  if (!messages) return;

  messages.innerHTML = "";

  if (!aiHistory.length) {
    const welcome = document.createElement("div");

    welcome.className = "gramx-ai-welcome";

    const title = document.createElement("strong");

    title.textContent = "✦ gramX AI";

    const description = document.createElement("div");

    description.textContent =
      "Привет! Я твой AI-помощник. Напиши мне сообщение или нажми на микрофон, чтобы поговорить голосом.";

    welcome.append(title, description);

    messages.appendChild(welcome);

    return;
  }

  aiHistory.forEach(item => {
    const bubble = document.createElement("div");

    bubble.className =
      "gramx-ai-message " +
      (item.role === "user"
        ? "gramx-ai-user"
        : "gramx-ai-model");

    bubble.textContent = item.content;

    if (item.role === "model") {
      const speakButton = document.createElement("button");

      speakButton.type = "button";
      speakButton.className = "gramx-ai-speak";
      speakButton.textContent = "🔊 Озвучить";

      speakButton.addEventListener("click", () => {
        speakAIText(item.content, speakButton);
      });

      bubble.appendChild(speakButton);
    }

    messages.appendChild(bubble);
  });

  messages.scrollTop = messages.scrollHeight;
}

// ==========================================
// OPEN AI CHAT
// ==========================================


async function openAIChat() {
  if (!user) {
    notify("Сначала войди в аккаунт.");
    return;
  }

  if ($("gramx-ai-window")) return;

  aiStorageKey = "gramx_ai_history_" + user.id;
  loadAIHistory();

  aiSelectedAttachments = [];

  const overlay = document.createElement("div");
  overlay.id = "gramx-ai-window";

  const panel = document.createElement("div");
  panel.className = "gramx-ai-panel";

  panel.innerHTML = `
    <div class="gramx-ai-header">
      <div class="gramx-ai-title">
        <span>✦</span>
        <div>gramX AI</div>
      </div>

      <div class="gramx-ai-header-actions">
        <button type="button" id="gramx-ai-clear">
          Очистить
        </button>
        <button type="button" id="gramx-ai-close">
          ✕
        </button>
      </div>
    </div>

    <div class="gramx-ai-messages" id="gramx-ai-messages"></div>
    <div class="gramx-ai-status" id="gramx-ai-status"></div>

    <div id="gramx-ai-attachments-preview"></div>

    <div class="gramx-ai-footer">
      <input
        type="file"
        id="gramx-ai-file-input"
        accept="image/jpeg,image/png,image/webp,application/pdf,text/plain"
        multiple
        hidden
      >

      <button
        type="button"
        id="gramx-ai-attach"
        title="Прикрепить фото или документ"
      >📎</button>

      <textarea
        id="gramx-ai-input"
        placeholder="Напиши сообщение..."
        rows="1"
      ></textarea>

      <button
        type="button"
        id="gramx-ai-mic"
        class="gramx-ai-mic"
        title="Записать голосовое сообщение"
      >🎙️</button>

      <button type="button" id="gramx-ai-send">➤</button>
    </div>
  `;

  overlay.appendChild(panel);
  document.body.appendChild(overlay);

  const input = $("gramx-ai-input");
  const send = $("gramx-ai-send");
  const mic = $("gramx-ai-mic");
  const fileInput = $("gramx-ai-file-input");
  const attach = $("gramx-ai-attach");
  const preview = $("gramx-ai-attachments-preview");

  function renderAttachments() {
    preview.replaceChildren();

    aiSelectedAttachments.forEach((item, index) => {
      const card = document.createElement("div");
      card.className = "gramx-ai-attachment-item";

      const info = document.createElement("span");
      info.textContent = `${item.name} (${(item.size / 1024 / 1024).toFixed(2)} МБ)`;

      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "✕";
      remove.title = "Удалить файл";

      remove.addEventListener("click", () => {
        aiSelectedAttachments.splice(index, 1);
        renderAttachments();
      });

      card.append(info, remove);

      if (item.type.startsWith("image/")) {
        const image = document.createElement("img");
        image.src = URL.createObjectURL(item);
        image.alt = item.name;
        image.style.cssText =
          "width:56px;height:56px;object-fit:cover;border-radius:8px;";
        card.prepend(image);
      }

      preview.appendChild(card);
    });
  }

  attach.addEventListener("click", () => {
    if (aiBusy) return;
    fileInput.click();
  });

  fileInput.addEventListener("change", () => {
    const allowed = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf",
      "text/plain"
    ];

    for (const file of Array.from(fileInput.files || [])) {
      if (aiSelectedAttachments.length >= 5) {
        notify("Можно прикрепить максимум 5 файлов.");
        break;
      }

      if (!allowed.includes(file.type)) {
        notify(`Формат файла ${file.name} не поддерживается.`);
        continue;
      }

      if (file.size > 5 * 1024 * 1024) {
        notify(`Файл ${file.name} больше 5 МБ.`);
        continue;
      }

      if (
        aiSelectedAttachments.some(item =>
          item.name === file.name && item.size === file.size
        )
      ) {
        continue;
      }

      const totalSize =
        aiSelectedAttachments.reduce((sum, item) => sum + item.size, 0)
        + file.size;

      if (totalSize > 7 * 1024 * 1024) {
        notify("Общий размер файлов не должен превышать 7 МБ.");
        continue;
      }

      aiSelectedAttachments.push(file);
    }

    fileInput.value = "";
    renderAttachments();
  });

  renderAIHistory();

  send.addEventListener("click", () => {
    sendAIMessage();
  });

  input.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendAIMessage();
    }
  });

  mic.addEventListener("click", () => {
    if (aiRecording) {
      stopAIRecording();
    } else {
      startAIRecording();
    }
  });

  $("gramx-ai-close").addEventListener("click", () => {
    if (aiRecording) stopAIRecording(true);
    window.speechSynthesis?.cancel();
    aiSelectedAttachments = [];
    overlay.remove();
  });

  $("gramx-ai-clear").addEventListener("click", () => {
    if (!confirm("Очистить историю gramX AI?")) return;
    aiHistory = [];
    saveAIHistory();
    renderAIHistory();
  });

  overlay.addEventListener("click", event => {
    if (event.target === overlay) {
      if (aiRecording) stopAIRecording(true);
      window.speechSynthesis?.cancel();
      aiSelectedAttachments = [];
      overlay.remove();
    }
  });

  input.focus();
}


// ==========================================
// MICROPHONE RECORDING
// ==========================================

async function startAIRecording() {
  if (aiBusy || aiRecording) return;

  if (!navigator.mediaDevices?.getUserMedia) {
    notify(
      "Микрофон недоступен. Открой gramX через Safari или HTTPS."
    );
    return;
  }

  if (typeof MediaRecorder === "undefined") {
    notify("Запись аудио не поддерживается браузером.");
    return;
  }

  try {
    const stream =
      await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });

    aiRecordingStream = stream;

    aiAudioChunks = [];

    aiDiscardRecording = false;

    const mimeTypes = [
      "audio/mp4",
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/ogg;codecs=opus"
    ];

    let selectedMime = "";

    for (const type of mimeTypes) {
      if (MediaRecorder.isTypeSupported(type)) {
        selectedMime = type;
        break;
      }
    }

    aiMediaRecorder = selectedMime
      ? new MediaRecorder(stream, {
          mimeType: selectedMime
        })
      : new MediaRecorder(stream);

    aiMediaRecorder.ondataavailable = event => {
      if (event.data && event.data.size > 0) {
        aiAudioChunks.push(event.data);
      }
    };

    aiMediaRecorder.onstop = async () => {
      const recorder = aiMediaRecorder;

      aiMediaRecorder = null;

      if (aiRecordingStream) {
        aiRecordingStream.getTracks().forEach(track => {
          track.stop();
        });

        aiRecordingStream = null;
      }

      clearTimeout(aiRecordingTimer);

      aiRecordingTimer = null;

      aiRecording = false;

      const mic = $("gramx-ai-mic");

      if (mic) {
        mic.classList.remove("recording");
        mic.textContent = "🎙️";
      }

      if (aiDiscardRecording) {
        aiAudioChunks = [];
        aiDiscardRecording = false;
        return;
      }

      const mimeType =
        recorder?.mimeType ||
        "audio/webm";

      const audioBlob = new Blob(
        aiAudioChunks,
        { type: mimeType }
      );

      aiAudioChunks = [];

      if (!audioBlob.size) {
        notify("Не удалось записать аудио.");
        return;
      }

      if (audioBlob.size > 5 * 1024 * 1024) {
        notify("Аудиозапись слишком большая. Попробуй записать короче.");
        return;
      }

      setAIStatus("Отправляю голосовое сообщение...");

      try {
        const audioBase64 = await blobToBase64(audioBlob);

        await sendAIMessage({
          audioBase64,
          mimeType: mimeType.split(";")[0]
        });

      } catch (error) {
        console.error("[gramX AI] Audio error:", error);

        notify(
          "Ошибка обработки аудио: " +
          getErrorMessage(error)
        );

      } finally {
        setAIStatus("");
      }
    };

    aiMediaRecorder.start(250);

    aiRecording = true;

    const mic = $("gramx-ai-mic");

    if (mic) {
      mic.classList.add("recording");
      mic.textContent = "⏹";
    }

    setAIStatus(
      "🔴 Запись идёт. Нажми ⏹, чтобы отправить."
    );

    aiRecordingTimer = setTimeout(() => {
      if (aiRecording) {
        stopAIRecording();
      }
    }, 45000);

  } catch (error) {
    console.error("[gramX AI] Microphone error:", error);

    if (aiRecordingStream) {
      aiRecordingStream.getTracks().forEach(track => {
        track.stop();
      });

      aiRecordingStream = null;
    }

    notify(
      "Не удалось включить микрофон. Проверь разрешение на запись."
    );
  }
}

// ==========================================
// STOP RECORDING
// ==========================================

function stopAIRecording(discard = false) {
  if (!aiMediaRecorder) return;

  aiDiscardRecording = discard;

  clearTimeout(aiRecordingTimer);

  aiRecordingTimer = null;

  if (aiMediaRecorder.state !== "inactive") {
    aiMediaRecorder.stop();
  }
}

// ==========================================
// BLOB TO BASE64
// ==========================================

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onloadend = () => {
      const result = String(reader.result || "");

      const comma = result.indexOf(",");

      if (comma === -1) {
        reject(new Error("Не удалось прочитать аудио."));
        return;
      }

      resolve(result.substring(comma + 1));
    };

    reader.onerror = () => {
      reject(new Error("Ошибка чтения аудио."));
    };

    reader.readAsDataURL(blob);
  });
}

// ==========================================
// AI STATUS
// ==========================================

function setAIStatus(message) {
  const status = $("gramx-ai-status");

  if (status) {
    status.textContent = message || "";
  }
}

// ==========================================
// SEND AI MESSAGE
// ==========================================


async function sendAIMessage(audioPayload = null) {
  const input = $("gramx-ai-input");
  const send = $("gramx-ai-send");

  if (!input || !send || aiBusy) return;

  const message = input.value.trim();
  const attachmentsToSend = [...aiSelectedAttachments];

  if (!message && !audioPayload && !attachmentsToSend.length) return;

  if (audioPayload && attachmentsToSend.length) {
    notify("Отправь голосовое сообщение и файлы отдельно.");
    return;
  }

  if (!user) {
    notify("Сессия завершена. Войди снова.");
    return;
  }

  let userContent;

  if (audioPayload) {
    userContent = "🎙 Голосовое сообщение";
  } else if (attachmentsToSend.length) {
    const fileNames = attachmentsToSend
      .map(file => file.name)
      .join(", ");

    userContent =
      "📎 Файлы: " + fileNames +
      (message ? "\n" + message : "\nПроанализируй прикреплённые файлы.");
  } else {
    userContent = message;
  }

  aiHistory.push({
    role: "user",
    content: userContent
  });

  input.value = "";

  saveAIHistory();
  renderAIHistory();

  aiBusy = true;

  send.disabled = true;
  send.textContent = "…";

  const mic = $("gramx-ai-mic");
  const attach = $("gramx-ai-attach");

  if (mic) mic.disabled = true;
  if (attach) attach.disabled = true;

  const fileInput = $("gramx-ai-file-input");

  if (fileInput) fileInput.disabled = true;

  const messagesElement = $("gramx-ai-messages");

  const loading = document.createElement("div");

  loading.className =
    "gramx-ai-message gramx-ai-model";

  loading.id = "gramx-ai-loading";

  loading.textContent = audioPayload
    ? "🎧 Слушаю сообщение..."
    : attachmentsToSend.length
      ? "📎 Анализирую файлы..."
      : "Думаю...";

  messagesElement?.appendChild(loading);

  if (messagesElement) {
    messagesElement.scrollTop =
      messagesElement.scrollHeight;
  }

  let requestSucceeded = false;

  try {
    const {
      data: sessionData,
      error: sessionError
    } = await supabase.auth.getSession();

    const accessToken =
      sessionData?.session?.access_token;

    if (sessionError || !accessToken) {
      throw new Error(
        "Нет активной сессии. Выйди из gramX и войди снова."
      );
    }

    const historyForRequest = audioPayload
      ? aiHistory.slice(0, -1).slice(-29)
      : aiHistory.slice(-30);

    const requestBody = {
      messages: historyForRequest
    };

    if (audioPayload) {
      requestBody.audioBase64 =
        audioPayload.audioBase64;

      requestBody.mimeType =
        audioPayload.mimeType;
    }

    if (attachmentsToSend.length) {
      requestBody.attachments = [];

      for (const file of attachmentsToSend) {
        const base64 = await blobToBase64(file);

        requestBody.attachments.push({
          name: file.name,
          mimeType: file.type,
          base64
        });
      }
    }

    console.log("[gramX AI] Отправка запроса...");

    const { data, error } =
      await supabase.functions.invoke(
        "rapid-responder",
        {
          headers: {
            Authorization: `Bearer ${accessToken}`
          },
          body: requestBody
        }
      );

    if (error) {
      console.error("[gramX AI] Error:", error);

      let details =
        error.message || "Ошибка вызова функции";

      try {
        const response = error.context;

        if (
          response &&
          typeof response.json === "function"
        ) {
          const body = await response.json();
          details = body?.error || details;
        }
      } catch {}

      throw new Error(details);
    }

    if (data?.error) {
      throw new Error(data.error);
    }

    if (!data?.answer) {
      throw new Error("Сервер не вернул ответ.");
    }

    aiHistory.push({
      role: "model",
      content: String(data.answer)
    });

    requestSucceeded = true;

    saveAIHistory();

  } catch (error) {
    console.error("[gramX AI] Error:", error);

    aiHistory.push({
      role: "model",
      content:
        "Не удалось получить ответ от AI.\n\n" +
        getErrorMessage(error)
    });

    saveAIHistory();

  } finally {
    if (requestSucceeded && attachmentsToSend.length) {
      aiSelectedAttachments = [];

      const preview = $("gramx-ai-attachments-preview");

      if (preview) {
        preview.replaceChildren();
      }
    }

    aiBusy = false;

    const currentSend = $("gramx-ai-send");

    if (currentSend) {
      currentSend.disabled = false;
      currentSend.textContent = "➤";
    }

    const currentMic = $("gramx-ai-mic");

    if (currentMic) {
      currentMic.disabled = false;
    }

    const currentAttach = $("gramx-ai-attach");

    if (currentAttach) {
      currentAttach.disabled = false;
    }

    const currentFileInput = $("gramx-ai-file-input");

    if (currentFileInput) {
      currentFileInput.disabled = false;
    }

    renderAIHistory();

    $("gramx-ai-input")?.focus();
  }
}


// ==========================================
// BOOT
// ==========================================

async function boot() {
  installExtraStyles();
  ensureCallLabels();

  setupChatList();
  setupNavigation();
  setupAuth();
  setupButtons();
  setupAI();

  addChatSearchButton();

  const savedWallpaper = localStorage.getItem("gramx_wallpaper");

  if (savedWallpaper) {
    applyWallpaper(savedWallpaper);
  }

  const {
    data: { session },
    error
  } = await supabase.auth.getSession();

  if (error) {
    notify("Ошибка авторизации: " + error.message);
    return;
  }

  await handleSession(session);

  supabase.auth.onAuthStateChange((_event, session) => {
    handleSession(session).catch(error => {
      console.error(error);
      notify(getErrorMessage(error));
    });
  });

  console.log("[gramX] Приложение запущено.");
}

boot().catch(error => {
  console.error("[gramX] Boot error:", error);
  notify("Ошибка запуска: " + getErrorMessage(error));
});
