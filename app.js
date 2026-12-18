




import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const SUPABASE_URL = "https://vuroddzspugvodsmrbby.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_N-aYa28YZGYW-Jxb5_5Gxg_0a_JGTjf";
const BUCKET = "chat-media";

// ВСТАВЬ СЮДА СВОЙ ПАРОЛЬ METERED
const METERED_PASSWORD = "e9r02S46XmV57goI";

const ICE_SERVERS = [
  { urls: "stun:stun.relay.metered.ca:80" },
  {
    urls: "turn:global.relay.metered.ca:80",
    username: "8e15d7480e0f01476d879056",
    credential: METERED_PASSWORD
  },
  {
    urls: "turn:global.relay.metered.ca:80?transport=tcp",
    username: "8e15d7480e0f01476d879056",
    credential: METERED_PASSWORD
  },
  {
    urls: "turn:global.relay.metered.ca:443",
    username: "8e15d7480e0f01476d879056",
    credential: METERED_PASSWORD
  },
  {
    urls: "turns:global.relay.metered.ca:443?transport=tcp",
    username: "8e15d7480e0f01476d879056",
    credential: METERED_PASSWORD
  }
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
let incomingCandidates = [];
let outgoingCandidates = [];
let signalingReady = false;

// УВЕДОМЛЕНИЯ

function notify(message) {
  const n = $("notice");
  if (!n) return;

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

// ПРОФИЛЬ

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

// СОБЕСЕДНИК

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

// СПИСОК ЧАТОВ

async function refreshChats() {
  const { data: members, error } = await supabase
    .from("conversation_members")
    .select("conversation_id")
    .eq("user_id", user.id);

  if (error) {
    notify(error.message);
    return;
  }

  const list = $("chatList");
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
      console.warn("Ошибка загрузки собеседника:", error);
    }

    const b = document.createElement("button");
    b.className = "chatitem";
    b.innerHTML =
      `<strong>${escapeText(title)}</strong><span>Открыть переписку</span>`;

    b.onclick = () => openConversation(id, title, friendId, b);
    list.append(b);
  }

  if (!list.children.length) {
    list.innerHTML = '<div class="empty">Пока нет чатов.</div>';
  }
}

// ОТКРЫТИЕ ЧАТА

async function openConversation(id, title, friendId, button) {
  activeConversation = id;
  activeFriend = friendId || null;

  if (!activeFriend) {
    try {
      activeFriend = await getFriendId(id);
    } catch (error) {
      notify("Ошибка поиска собеседника: " + error.message);
    }
  }

  document.querySelectorAll(".chatitem")
    .forEach(x => x.classList.remove("active"));

  button?.classList.add("active");

  $("chatTitle").textContent = title;
  $("chatSubtitle").textContent = "Сообщения синхронизируются онлайн";

  $("message").disabled = false;
  $("send").disabled = false;
  $("photoButton").disabled = false;
  $("voiceButton").disabled = false;

  $("audioCallButton").disabled = !activeFriend;
  $("videoCallButton").disabled = !activeFriend;

  if (activeFriend) {
    $("chatSubtitle").textContent = "Собеседник найден · звонки доступны";
  } else {
    $("chatSubtitle").textContent = "Не удалось определить собеседника";
    notify("В этом чате не найден второй участник.");
  }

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
    }, payload => {
      if (activeConversation === id) {
        renderMessage(payload.new);
      }
    })
    .subscribe();
}

// СООБЩЕНИЯ

async function loadMessages() {
  $("messages").innerHTML = "";

  const { data, error } = await supabase
    .from("messages")
    .select("id,sender_id,body,created_at,message_type,media_path")
    .eq("conversation_id", activeConversation)
    .order("created_at")
    .limit(100);

  if (error) {
    notify(error.message);
    return;
  }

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
      d.append(img);
    } else {
      const audio = document.createElement("audio");
      audio.controls = true;
      audio.preload = "metadata";
      audio.src = data.signedUrl;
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

// СОЗДАНИЕ ЧАТА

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

  if (error || !friend) {
    return notify("Пользователь не найден.");
  }

  const { data: mine, error: mineError } = await supabase
    .from("conversation_members")
    .select("conversation_id")
    .eq("user_id", user.id);

  if (mineError) return notify(mineError.message);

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

      $("friend").value = "";

      return openConversation(
        row.conversation_id,
        friend.username,
        friend.id,
        b
      );
    }
  }

  const { data: conv, error: convError } = await supabase
    .from("conversations")
    .insert({ created_by: user.id })
    .select()
    .single();

  if (convError) return notify(convError.message);

  const { error: memberError } = await supabase
    .from("conversation_members")
    .insert([
      { conversation_id: conv.id, user_id: user.id },
      { conversation_id: conv.id, user_id: friend.id }
    ]);

  if (memberError) return notify(memberError.message);

  await refreshChats();

  const b = [...$("chatList").children]
    .find(x => x.textContent.includes(friend.username));

  $("friend").value = "";

  await openConversation(conv.id, friend.username, friend.id, b);
}

// ОТПРАВКА ТЕКСТА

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

// ФОТО И ГОЛОСОВЫЕ

async function uploadMedia(file, type) {
  if (!activeConversation || !file || sendingMedia) return;

  if (type === "image" && !file.type.startsWith("image/")) {
    return notify("Выбери изображение.");
  }

  if (type === "audio" && !file.type.startsWith("audio/")) {
    return notify("Неподдерживаемый аудиоформат.");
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

    notify(type === "image"
      ? "Фотография отправлена!"
      : "Голосовое отправлено!");
  } catch (error) {
    notify("Ошибка отправки: " + error.message);
  } finally {
    sendingMedia = false;
  }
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
    return notify("Запись не поддерживается.");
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
      notify("Ошибка записи: " + (event.error?.message || "неизвестная ошибка"));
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
        return notify("Аудиоданные не получены.");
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

    $("voiceButton").textContent = "■ Стоп";
    $("voiceButton").classList.add("recording");

    notify("Идёт запись. Нажми ещё раз, чтобы отправить.");
  } catch (error) {
    recordingStream?.getTracks().forEach(track => track.stop());

    recordingStream = null;
    recorder = null;

    resetRecordingButton();

    notify("Ошибка микрофона: " + error.message);
  }
}

function stopRecording() {
  if (recorder?.state === "recording") {
    $("voiceButton").disabled = true;
    $("voiceButton").textContent = "Обработка...";
    recorder.stop();
  }
}

function choosePhoto() {
  $("photoInput").click();
}

// ЗВОНКИ

function showIncoming(call) {
  incomingCall = call;

  $("incomingName").textContent = call.callerName || "Пользователь";

  $("incomingType").textContent =
    call.mode === "video"
      ? "Входящий видеозвонок"
      : "Входящий аудиозвонок";

  $("incomingOverlay").classList.remove("hidden");
}

function hideIncoming() {
  $("incomingOverlay").classList.add("hidden");
}

function showCallScreen(name, mode) {
  $("callName").textContent = name || "Пользователь";

  $("callTypeLabel").textContent =
    mode === "video" ? "Видеозвонок" : "Аудиозвонок";

  $("callStatus").textContent = "Соединение...";
  $("callOverlay").classList.remove("hidden");
}

function setCallStatus(message) {
  $("callStatus").textContent = message;
}

// ОТПРАВКА СИГНАЛОВ

async function sendSignal(type, payload = null) {
  if (!currentCall || !currentCall.recipientId) {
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

// МИКРОФОН И КАМЕРА

async function getMedia(mode) {
  return navigator.mediaDevices.getUserMedia({
    audio: true,
    video: mode === "video"
      ? { facingMode }
      : false
  });
}

// WEBRTC

function createPeer() {
  peer = new RTCPeerConnection({
    iceServers: ICE_SERVERS,
    iceCandidatePoolSize: 10
  });

  remoteStream = new MediaStream();

  $("remoteVideo").srcObject = remoteStream;
  $("remoteAudio").srcObject = remoteStream;

  peer.ontrack = event => {
    const tracks = event.streams[0]?.getTracks() || [event.track];

    tracks.forEach(track => {
      if (!remoteStream.getTracks().some(t => t.id === track.id)) {
        remoteStream.addTrack(track);
      }
    });

    $("remoteVideo").play().catch(() => {});
    $("remoteAudio").play().catch(() => {});

    $("videoPlaceholder").classList.add("hidden");
    setCallStatus("На связи");
  };

  peer.onicecandidate = event => {
    if (!event.candidate) return;

    const candidate = event.candidate.toJSON();

    if (signalingReady) {
      sendSignal("ice", candidate).catch(error => {
        notify("Ошибка передачи соединения: " + error.message);
      });
    } else {
      outgoingCandidates.push(candidate);
    }
  };

  peer.onconnectionstatechange = () => {
    if (!peer) return;

    if (peer.connectionState === "connected") {
      setCallStatus("На связи");
    } else if (peer.connectionState === "disconnected") {
      setCallStatus("Связь прервана...");
    } else if (peer.connectionState === "failed") {
      setCallStatus("Не удалось установить связь. Попробуйте ещё раз.");
    } else if (peer.connectionState === "closed") {
      setCallStatus("Звонок завершён");
    }
  };

  localStream.getTracks().forEach(track => {
    peer.addTrack(track, localStream);
  });

  $("localVideo").srcObject =
    callMode === "video" ? localStream : null;

  $("videoPlaceholder").classList.toggle(
    "hidden",
    callMode === "video"
  );
}

// ICE-КАНДИДАТЫ

async function addPendingCandidates() {
  if (!peer?.remoteDescription) return;

  const candidates = [...pendingCandidates];
  pendingCandidates = [];

  for (const candidate of candidates) {
    try {
      await peer.addIceCandidate(new RTCIceCandidate(candidate));
    } catch (error) {
      console.warn("ICE candidate:", error);
    }
  }
}

// ВХОДЯЩИЕ СИГНАЛЫ

async function handleSignal(signal) {
  if (!signal || signal.sender_id === user.id) return;

  // ВХОДЯЩИЙ ЗВОНОК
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

  // ICE-КАНДИДАТЫ
  if (signal.signal_type === "ice") {
    if (currentCall && signal.call_id === currentCall.id) {
      if (peer?.remoteDescription) {
        try {
          await peer.addIceCandidate(
            new RTCIceCandidate(signal.payload)
          );
        } catch (error) {
          console.warn("ICE:", error);
        }
      } else {
        pendingCandidates.push(signal.payload);
      }
      return;
    }

    if (incomingCall && signal.call_id === incomingCall.id) {
      incomingCandidates.push({
        callId: signal.call_id,
        candidate: signal.payload
      });
      return;
    }

    // Кандидат мог прийти раньше самого offer
    incomingCandidates.push({
      callId: signal.call_id,
      candidate: signal.payload
    });

    return;
  }

  if (!currentCall || signal.call_id !== currentCall.id) return;

  // ОТВЕТ НА ЗВОНОК
  if (signal.signal_type === "answer" && isCaller) {
    await peer.setRemoteDescription(
      new RTCSessionDescription(signal.payload.sdp)
    );

    await addPendingCandidates();

    setCallStatus("Соединяем...");
  }

  // ЗАВЕРШЕНИЕ ИЛИ ОТКЛОНЕНИЕ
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

// ПОДПИСКА НА ЗВОНКИ

async function startSignalListener() {
  if (signalChannel) {
    await supabase.removeChannel(signalChannel);
    signalChannel = null;
  }

  signalChannel = supabase
    .channel("calls-for-" + user.id)
    .on("postgres_changes", {
      event: "INSERT",
      schema: "public",
      table: "call_signals",
      filter: `recipient_id=eq.${user.id}`
    }, event => {
      handleSignal(event.new).catch(error => {
        notify("Ошибка звонка: " + error.message);
      });
    })
    .subscribe(status => {
      if (status === "SUBSCRIBED") {
        console.log("Call signals connected");
      }
    });
}

// НАЧАЛО ЗВОНКА

async function startCall(mode) {
  if (!activeConversation || !activeFriend) {
    return notify("Сначала открой переписку с пользователем.");
  }

  if (currentCall || incomingCall) {
    return notify("Уже есть активный звонок.");
  }

  if (
    !navigator.mediaDevices?.getUserMedia ||
    !window.RTCPeerConnection
  ) {
    return notify("Звонки не поддерживаются в этом браузере.");
  }

  if (
    !METERED_PASSWORD ||
    METERED_PASSWORD === "ВСТАВЬ_СВОЙ_METERED_PASSWORD"
  ) {
    return notify("Сначала вставь пароль Metered в app.js.");
  }

  callMode = mode;
  isCaller = true;

  pendingCandidates = [];
  incomingCandidates = [];
  outgoingCandidates = [];
  signalingReady = false;

  currentCall = {
    id: crypto.randomUUID(),
    conversationId: activeConversation,
    recipientId: activeFriend,
    name: $("chatTitle").textContent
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
  } catch (error) {
    notify("Не удалось начать звонок: " + error.message);
    await cleanupCall(false);
  }
}

// ПРИНЯТИЕ ЗВОНКА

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

  pendingCandidates = incomingCandidates
    .filter(item => item.callId === call.id)
    .map(item => item.candidate);

  incomingCandidates = incomingCandidates
    .filter(item => item.callId !== call.id);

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

    setCallStatus("Соединяем...");

    incomingCall = null;
  } catch (error) {
    notify("Не удалось принять звонок: " + error.message);
    await cleanupCall(false);
  }
}

// ОТКЛОНЕНИЕ ЗВОНКА

async function declineCall() {
  if (!incomingCall) return;

  const call = incomingCall;

  incomingCall = null;
  hideIncoming();

  incomingCandidates = incomingCandidates
    .filter(item => item.callId !== call.id);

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

// ЗАВЕРШЕНИЕ ЗВОНКА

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
  incomingCandidates = [];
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

  $("localVideo").srcObject = null;
  $("remoteVideo").srcObject = null;
  $("remoteAudio").srcObject = null;

  $("callOverlay").classList.add("hidden");
  $("incomingOverlay").classList.add("hidden");
  $("videoPlaceholder").classList.remove("hidden");

  muted = false;
  cameraOff = false;

  $("muteButton").textContent = "🎙 Микрофон";
  $("cameraButton").textContent = "📷 Камера";
}

// МИКРОФОН

function toggleMute() {
  if (!localStream) return;

  muted = !muted;

  localStream.getAudioTracks().forEach(track => {
    track.enabled = !muted;
  });

  $("muteButton").textContent =
    muted ? "🔇 Включить звук" : "🎙 Микрофон";
}

// КАМЕРА

function toggleCamera() {
  if (!localStream) return;

  const tracks = localStream.getVideoTracks();

  if (!tracks.length) {
    return notify("Это аудиозвонок.");
  }

  cameraOff = !cameraOff;

  tracks.forEach(track => {
    track.enabled = !cameraOff;
  });

  $("cameraButton").textContent =
    cameraOff ? "📷 Включить камеру" : "📷 Камера";
}

// ПЕРЕКЛЮЧЕНИЕ КАМЕРЫ

async function switchCamera() {
  if (!localStream || callMode !== "video") {
    return notify("Переключение доступно в видеозвонке.");
  }

  const oldTrack = localStream.getVideoTracks()[0];

  facingMode = facingMode === "user" ? "environment" : "user";

  try {
    const newStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode }
    });

    const newTrack = newStream.getVideoTracks()[0];

    const sender = peer?.getSenders()
      .find(s => s.track?.kind === "video");

    if (sender) {
      await sender.replaceTrack(newTrack);
    }

    if (oldTrack) {
      localStream.removeTrack(oldTrack);
      oldTrack.stop();
    }

    localStream.addTrack(newTrack);

    $("localVideo").srcObject = localStream;
    $("localVideo").play().catch(() => {});
  } catch (error) {
    facingMode = facingMode === "user" ? "environment" : "user";
    notify("Не удалось переключить камеру: " + error.message);
  }
}

// АВТОРИЗАЦИЯ

$("signup").onclick = async () => {
  const email = $("email").value.trim();
  const password = $("password").value;

  const { error } = await supabase.auth.signUp({
    email,
    password
  });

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
  await cleanupCall(false);

  if (realtimeChannel) {
    await supabase.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }

  await supabase.auth.signOut();
};

// КНОПКИ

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

$("audioCallButton").onclick = () => startCall("audio");
$("videoCallButton").onclick = () => startCall("video");

$("acceptButton").onclick = acceptCall;
$("declineButton").onclick = declineCall;

$("hangupButton").onclick = () => cleanupCall(true);

$("closeCallButton").onclick = () => {
  notify("Чтобы завершить звонок, нажми «Завершить».");
};

$("muteButton").onclick = toggleMute;
$("cameraButton").onclick = toggleCamera;
$("switchCameraButton").onclick = switchCamera;

// ЗАПУСК

async function boot() {
  const {
    data: { session }
  } = await supabase.auth.getSession();

  if (session) {
    user = session.user;

    try {
      await loadProfile();
      showApp();
      await refreshChats();
      await startSignalListener();
    } catch (error) {
      notify(error.message);
    }
  }

  supabase.auth.onAuthStateChange(async (_event, session) => {
    if (!session) {
      user = null;
      profile = null;
      activeFriend = null;
      activeConversation = null;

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
      await refreshChats();
      await startSignalListener();
    } catch (error) {
      notify(error.message);
    }
  });
}

boot();
