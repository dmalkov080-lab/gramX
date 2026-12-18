

import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const SUPABASE_URL = "https://vuroddzspugvodsmrbby.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_N-aYa28YZGYW-Jxb5_5Gxg_0a_JGTjf";
const BUCKET = "chat-media";

const $ = id => document.getElementById(id);

let supabase;
let user;
let profile;
let activeConversation = null;
let realtimeChannel = null;
let recorder = null;
let recordingStream = null;
let audioChunks = [];
let sendingMedia = false;

function notify(message) {
  const n = $("notice");
  n.textContent = message;
  n.classList.add("show");
  setTimeout(() => n.classList.remove("show"), 4000);
}

function escapeText(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function showApp() {
  $("auth").classList.add("hidden");
  $("messenger").classList.remove("hidden");
  $("account").textContent = "@" + profile.username;
}

function showAuth() {
  $("auth").classList.remove("hidden");
  $("messenger").classList.add("hidden");
  $("account").textContent = "Не выполнен вход";
}

async function loadProfile() {
  const { data, error } = await supabase
    .from("profiles")
    .select("id,username,display_name")
    .eq("id", user.id)
    .maybeSingle();

  if (error) throw error;

  if (!data) {
    const username = $("username").value.trim().toLowerCase();

    if (!/^[a-z0-9_]{3,24}$/.test(username)) {
      throw new Error("Username: 3–24 символа, латиница, цифры и _");
    }

    const { data: created, error: e } = await supabase
      .from("profiles")
      .insert({
        id: user.id,
        username,
        display_name: username
      })
      .select()
      .single();

    if (e) throw e;
    profile = created;
  } else {
    profile = data;
  }
}

async function refreshChats() {
  const { data: members, error } = await supabase
    .from("conversation_members")
    .select("conversation_id")
    .eq("user_id", user.id);

  if (error) return notify(error.message);

  const list = $("chatList");
  list.innerHTML = "";

  for (const row of members || []) {
    const id = row.conversation_id;

    const { data: others } = await supabase
      .from("conversation_members")
      .select("profiles(username)")
      .eq("conversation_id", id)
      .neq("user_id", user.id);

    const title = (others || [])
      .map(x => x.profiles?.username)
      .filter(Boolean)
      .join(", ") || "Избранное";

    const b = document.createElement("button");
    b.className = "chatitem";
    b.innerHTML = `<strong>${escapeText(title)}</strong><span>Открыть переписку</span>`;
    b.onclick = () => openConversation(id, title, b);
    list.append(b);
  }

  if (!list.children.length) {
    list.innerHTML = '<div class="empty">Пока нет чатов.</div>';
  }
}

async function openConversation(id, title, button) {
  activeConversation = id;

  document.querySelectorAll(".chatitem")
    .forEach(x => x.classList.remove("active"));

  button?.classList.add("active");

  $("chatTitle").textContent = title;
  $("chatSubtitle").textContent = "Участники чата могут читать сообщения";
  $("message").disabled = false;
  $("send").disabled = false;
  $("photoButton").disabled = false;
  $("voiceButton").disabled = false;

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
      payload => {
        if (activeConversation === id) {
          renderMessage(payload.new);
        }
      }
    )
    .subscribe();
}

async function loadMessages() {
  $("messages").innerHTML = "";

  const { data, error } = await supabase
    .from("messages")
    .select("id,sender_id,body,created_at,message_type,media_path")
    .eq("conversation_id", activeConversation)
    .order("created_at")
    .limit(100);

  if (error) return notify(error.message);

  for (const message of data || []) {
    await renderMessage(message);
  }
}

async function renderMessage(m) {
  if (document.querySelector(`[data-message="${m.id}"]`)) return;

  const d = document.createElement("div");
  d.className = "bubble" + (m.sender_id === user.id ? " mine" : "");
  d.dataset.message = m.id;

  const type = m.message_type || "text";

  if (type === "image" || type === "audio") {
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(m.media_path, 3600);

    if (error || !data?.signedUrl) {
      d.textContent = "Файл недоступен";
    } else if (type === "image") {
      const img = document.createElement("img");
      img.src = data.signedUrl;
      img.alt = "Фотография";
      img.style.maxWidth = "100%";
      img.style.maxHeight = "320px";
      img.style.borderRadius = "12px";
      img.style.display = "block";
      d.append(img);
    } else {
      const audio = document.createElement("audio");
      audio.controls = true;
      audio.preload = "metadata";
      audio.src = data.signedUrl;
      audio.style.maxWidth = "100%";
      d.append(audio);
    }
  } else {
    d.textContent = m.body || "";
  }

  const time = document.createElement("small");
  time.textContent = new Date(m.created_at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });

  d.append(time);
  $("messages").append(d);
  $("messages").scrollTop = $("messages").scrollHeight;
}

async function startChat() {
  const username = $("friend").value.trim().toLowerCase();

  if (!username) return;

  if (username === profile.username) {
    return notify("Нельзя начать чат с самим собой.");
  }

  const { data: friend, error } = await supabase
    .from("profiles")
    .select("id,username")
    .eq("username", username)
    .maybeSingle();

  if (error || !friend) return notify("Пользователь не найден.");

  const { data: mine } = await supabase
    .from("conversation_members")
    .select("conversation_id")
    .eq("user_id", user.id);

  for (const row of mine || []) {
    const { data: match } = await supabase
      .from("conversation_members")
      .select("user_id")
      .eq("conversation_id", row.conversation_id)
      .eq("user_id", friend.id)
      .maybeSingle();

    if (match) {
      await refreshChats();

      const b = [...$("chatList").children]
        .find(x => x.textContent.includes(friend.username));

      return openConversation(row.conversation_id, friend.username, b);
    }
  }

  const { data: conv, error: e } = await supabase
    .from("conversations")
    .insert({ created_by: user.id })
    .select()
    .single();

  if (e) return notify(e.message);

  const { error: me } = await supabase
    .from("conversation_members")
    .insert([
      { conversation_id: conv.id, user_id: user.id },
      { conversation_id: conv.id, user_id: friend.id }
    ]);

  if (me) return notify(me.message);

  await refreshChats();

  const b = $("chatList").lastElementChild;
  await openConversation(conv.id, friend.username, b);
  $("friend").value = "";
}

async function sendMessage(event) {
  event?.preventDefault();

  const body = $("message").value.trim();
  if (!body || !activeConversation) return;

  $("send").disabled = true;

  const { error } = await supabase.from("messages").insert({
    conversation_id: activeConversation,
    sender_id: user.id,
    body,
    message_type: "text"
  });

  $("send").disabled = false;

  if (error) return notify(error.message);

  $("message").value = "";
}

async function uploadMedia(file, type) {
  if (!activeConversation || !file || sendingMedia) return;

  if (type === "image" && !file.type.startsWith("image/")) {
    return notify("Выбери изображение.");
  }

  if (type === "audio" && !file.type.startsWith("audio/")) {
    return notify("Неподдерживаемый аудиоформат: " + file.type);
  }

  if (file.size > 10 * 1024 * 1024) {
    return notify("Максимальный размер файла — 10 МБ.");
  }

  sendingMedia = true;

  const conversationId = activeConversation;
  const path = `${conversationId}/${user.id}/${crypto.randomUUID()}`;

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

    notify(type === "image" ? "Фотография отправлена!" : "Голосовое отправлено!");
  } catch (error) {
    notify("Ошибка отправки: " + error.message);
  } finally {
    sendingMedia = false;
  }
}

function choosePhoto() {
  $("photoInput").click();
}

function resetRecordingButton() {
  $("voiceButton").textContent = "🎙 Голос";
  $("voiceButton").classList.remove("recording");
  $("voiceButton").disabled = false;
}

async function startRecording() {
  if (!activeConversation) {
    return notify("Сначала открой чат.");
  }

  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    return notify("Safari не поддерживает запись через MediaRecorder.");
  }

  try {
    recordingStream = await navigator.mediaDevices.getUserMedia({
      audio: true
    });

    audioChunks = [];

    let options = {};

    if (MediaRecorder.isTypeSupported("audio/mp4")) {
      options = { mimeType: "audio/mp4" };
    } else if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
      options = { mimeType: "audio/webm;codecs=opus" };
    } else if (MediaRecorder.isTypeSupported("audio/webm")) {
      options = { mimeType: "audio/webm" };
    }

    const currentRecorder = new MediaRecorder(recordingStream, options);
    recorder = currentRecorder;

    currentRecorder.ondataavailable = event => {
      if (event.data && event.data.size > 0) {
        audioChunks.push(event.data);
      }
    };

    currentRecorder.onerror = event => {
      notify("Ошибка записи: " + (event.error?.message || "неизвестная ошибка"));
    };

    currentRecorder.onstop = async () => {
      const mimeType =
        currentRecorder.mimeType ||
        audioChunks[0]?.type ||
        "audio/mp4";

      const blob = new Blob(audioChunks, { type: mimeType });
      const chunksCount = audioChunks.length;

      recordingStream?.getTracks().forEach(track => track.stop());
      recordingStream = null;
      recorder = null;
      audioChunks = [];

      resetRecordingButton();

      if (!blob.size) {
        return notify("Аудиоданные не получены. Safari не сохранил запись.");
      }

      notify(
        `Запись получена: ${Math.round(blob.size / 1024)} КБ. Загружаю...`
      );

      const extension = mimeType.includes("webm") ? "webm" : "m4a";

      const file = new File(
        [blob],
        `voice-${Date.now()}.${extension}`,
        { type: mimeType }
      );

      await uploadMedia(file, "audio");
    };

    currentRecorder.start(1000);

    notify("Запись началась. Формат: " + (currentRecorder.mimeType || "автоматический"));

    $("voiceButton").textContent = "■ Стоп";
    $("voiceButton").classList.add("recording");

  } catch (error) {
    recordingStream?.getTracks().forEach(track => track.stop());
    recordingStream = null;
    recorder = null;
    resetRecordingButton();

    notify("Ошибка микрофона: " + error.message);
  }
}

function stopRecording() {
  if (!recorder || recorder.state !== "recording") return;

  $("voiceButton").disabled = true;
  $("voiceButton").textContent = "Обработка...";

  try {
    recorder.stop();
  } catch (error) {
    resetRecordingButton();
    notify("Не удалось остановить запись: " + error.message);
  }
}

async function boot() {
  supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  const { data: { session } } = await supabase.auth.getSession();

  if (session) {
    user = session.user;

    try {
      await loadProfile();
      showApp();
      await refreshChats();
    } catch (e) {
      notify(e.message);
    }
  }

  supabase.auth.onAuthStateChange(async (_event, session) => {
    if (!session) {
      user = null;
      profile = null;
      showAuth();
      return;
    }

    user = session.user;

    try {
      await loadProfile();
      showApp();
      await refreshChats();
    } catch (e) {
      notify(e.message);
    }
  });
}

$("signup").onclick = async () => {
  const email = $("email").value.trim();
  const password = $("password").value;

  const { error } = await supabase.auth.signUp({ email, password });

  if (error) {
    notify(error.message);
  } else {
    notify("Аккаунт создан. Теперь войди.");
  }
};

$("login").onclick = async () => {
  const { error } = await supabase.auth.signInWithPassword({
    email: $("email").value.trim(),
    password: $("password").value
  });

  if (error) notify(error.message);
};

$("logout").onclick = async () => {
  await supabase.auth.signOut();
};

$("startChat").onclick = startChat;
$("sendForm").onsubmit = sendMessage;
$("photoButton").onclick = choosePhoto;

$("photoInput").onchange = async event => {
  const file = event.target.files?.[0];

  if (file) await uploadMedia(file, "image");

  event.target.value = "";
};

$("voiceButton").onclick = () => {
  if (recorder?.state === "recording") {
    stopRecording();
  } else if (!recorder) {
    startRecording();
  }
};

boot();
