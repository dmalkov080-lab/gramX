






import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const SUPABASE_URL = "https://vuroddzspugvodsmrbby.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_N-aYa28YZGYW-Jxb5_5Gxg_0a_JGTjf";
const BUCKET = "chat-media";

// Старые раскрытые данные Metered не используем.
// Для восстановления звонков позже настроим безопасную выдачу TURN.
const METERED_PASSWORD = "";

const ICE_SERVERS = [
  { urls: "stun:stun.relay.metered.ca:80" }
];

const $ = id => document.getElementById(id);
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let user = null;
let profile = null;
let activeConversation = null;
let activeFriend = null;
let realtimeChannel = null;
let signalChannel = null;

let recorder = null;
let recordingStream = null;
let audioChunks = [];
let recordingStarted = 0;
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

let allMessages = [];
let callHistory = JSON.parse(localStorage.getItem("gramx_calls") || "[]");

function notify(message) {
  const n = $("notice");
  if (!n) {
    console.log(message);
    return;
  }
  n.textContent = message;
  n.classList.add("show");
  setTimeout(() => n.classList.remove("show"), 3500);
}

function escapeText(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;",
    '"': "&quot;", "'": "&#39;"
  }[c]));
}

function setText(id, value) {
  if ($(id)) $(id).textContent = value;
}

function addInterfaceStyles() {
  if ($("gramx-extra-styles")) return;

  const style = document.createElement("style");
  style.id = "gramx-extra-styles";
  style.textContent = `
    .bubble {
      position:relative;
      display:flex;
      flex-direction:column;
      gap:7px;
      padding:10px 12px;
      animation:gramIn .18s ease;
    }
    .bubble.mine { align-self:flex-end; background:#d9fdd3; }
    .bubble:not(.mine) { align-self:flex-start; }
    @keyframes gramIn {
      from {opacity:0; transform:translateY(5px)}
      to {opacity:1; transform:translateY(0)}
    }
    .message-time {
      align-self:flex-end;
      font-size:10px;
      color:#82909c;
    }
    .voice-player {
      display:flex;
      align-items:center;
      gap:10px;
      min-width:210px;
      max-width:280px;
      padding:3px 0;
    }
    .voice-play {
      width:42px;
      height:42px;
      border-radius:50%;
      flex-shrink:0;
      background:#3390ec;
      color:white;
      font-size:17px;
      display:grid;
      place-items:center;
    }
    .voice-info { flex:1; min-width:0; }
    .voice-wave {
      height:28px;
      display:flex;
      align-items:center;
      gap:2px;
      cursor:pointer;
      overflow:hidden;
    }
    .voice-wave i {
      display:block;
      width:3px;
      min-width:2px;
      border-radius:5px;
      background:#72aee8;
      height:var(--h);
    }
    .voice-wave i.played { background:#1685df; }
    .voice-duration {
      display:flex;
      justify-content:space-between;
      color:#82909c;
      font-size:11px;
      margin-top:3px;
    }
    .voice-recording {
      color:#e34c5b !important;
      background:#fff0f1 !important;
      animation:gramPulse 1s infinite;
    }
    @keyframes gramPulse {
      50% {opacity:.55}
    }
    .chatitem {
      width:100%;
      border:0;
      text-align:left;
      background:transparent;
      color:inherit;
    }
    .chatitem strong { display:block; }
    .chatitem span {
      display:block;
      font-size:12px;
      color:#82909c;
      margin-top:4px;
    }
    .gramx-tab-content {
      padding:22px;
      overflow:auto;
      flex:1;
      background:#f4f7fa;
    }
    .gramx-tab-content h2 { margin-top:0; }
    .gramx-setting {
      padding:15px;
      margin:10px 0;
      background:white;
      border-radius:13px;
    }
    .gramx-setting button {
      margin-top:8px;
    }
    .gramx-file-preview {
      max-width:100%;
      border-radius:12px;
    }
    .gramx-attachment {
      display:flex;
      gap:10px;
      align-items:center;
      margin:5px 0;
    }
    .gramx-attachment button {
      background:#edf4fa;
      color:#3390ec;
      padding:10px 13px;
      border-radius:12px;
    }
    .bottom-nav .nav-item.active { color:#3390ec; }
    .bubble img { cursor:pointer; }
  `;
  document.head.append(style);
}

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

async function refreshChats() {
  const { data: members, error } = await supabase
    .from("conversation_members")
    .select("conversation_id")
    .eq("user_id", user.id);

  if (error) return notify(error.message);

  const list = $("chatList");
  if (!list) return;
  list.innerHTML = "";

  for (const row of members || []) {
    const id = row.conversation_id;
    let friendId = null;
    let title = "Чат";

    try {
      friendId = await getFriendId(id);

      if (friendId) {
        const { data: friend } = await supabase
          .from("profiles")
          .select("username")
          .eq("id", friendId)
          .maybeSingle();

        title = friend?.username || "Пользователь";
      } else {
        title = "Избранное";
      }
    } catch (error) {
      console.warn(error);
    }

    const b = document.createElement("button");
    b.className = "chatitem";
    b.innerHTML = `
      <div class="chat-avatar">${escapeText(title.slice(0, 2).toUpperCase())}</div>
      <div>
        <strong>${escapeText(title)}</strong>
        <span>Открыть переписку</span>
      </div>
    `;
    b.onclick = () => openConversation(id, title, friendId, b);
    list.append(b);
  }

  if (!list.children.length) {
    list.innerHTML = '<div class="empty">Пока нет чатов.</div>';
  }
}

async function openConversation(id, title, friendId, button) {
  activeConversation = id;
  activeFriend = friendId || await getFriendId(id).catch(() => null);

  document.querySelectorAll(".chatitem")
    .forEach(x => x.classList.remove("active"));

  button?.classList.add("active");

  setText("chatTitle", title);
  setText("chatSubtitle", activeFriend
    ? "В сети через gramX"
    : "Не удалось определить собеседника");

  $("message").disabled = false;
  $("send").disabled = false;
  $("photoButton").disabled = false;
  $("voiceButton").disabled = false;
  $("audioCallButton").disabled = !activeFriend;
  $("videoCallButton").disabled = !activeFriend;

  $("messenger").classList.add("chat-open");

  if (realtimeChannel) {
    await supabase.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }

  await loadMessages();

  realtimeChannel = supabase
    .channel("messages-" + id)
    .on("postgres_changes", {
      event: "INSERT",
      schema: "public",
      table: "messages",
      filter: `conversation_id=eq.${id}`
    }, async payload => {
      if (activeConversation === id) {
        await renderMessage(payload.new);
        allMessages.push(payload.new);
      }
    })
    .subscribe();
}

async function loadMessages() {
  $("messages").innerHTML = "";
  allMessages = [];

  const { data, error } = await supabase
    .from("messages")
    .select("id,sender_id,body,created_at,message_type,media_path")
    .eq("conversation_id", activeConversation)
    .order("created_at")
    .limit(100);

  if (error) return notify(error.message);

  allMessages = data || [];

  if (!allMessages.length) {
    $("messages").innerHTML =
      '<div class="welcome-chat"><div class="welcome-icon">✉</div><h3>Начни общение</h3><p>Напиши первое сообщение.</p></div>';
    return;
  }

  for (const message of allMessages) await renderMessage(message);
}

function makeWave() {
  return Array.from({ length:  thirtyBars }, (_, i) => {
    const h = 5 + ((i * 17 + 13) % 20);
    return `<i style="--h:${h}px"></i>`;
  }).join("");
}


