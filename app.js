import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

// Project URL and publishable key. Never put a Supabase secret/service_role key here.
const SUPABASE_URL = "https://vuroddzspugvodsmrbby.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_N-aYa28YZGYW-Jxb5_5Gxg_0a_JGTjf";
const configured = true;
const $ = id => document.getElementById(id);
let supabase, user, profile, activeConversation = null, realtimeChannel = null;

function notify(message){const n=$("notice");n.textContent=message;n.classList.add("show");setTimeout(()=>n.classList.remove("show"),2600)}
function escapeText(value){return String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function showApp(){ $("auth").classList.add("hidden");$("messenger").classList.remove("hidden");$("account").textContent="@"+profile.username; }
function showAuth(){ $("auth").classList.remove("hidden");$("messenger").classList.add("hidden");$("account").textContent="Не выполнен вход"; }

async function loadProfile(){
  const {data,error}=await supabase.from("profiles").select("id,username,display_name").eq("id",user.id).maybeSingle();
  if(error) throw error;
  if(!data){const username=$("username").value.trim().toLowerCase();if(!/^[a-z0-9_]{3,24}$/.test(username))throw new Error("Username: 3–24 символа, латиница, цифры и _");const {data:created,error:e}=await supabase.from("profiles").insert({id:user.id,username,display_name:username}).select().single();if(e)throw e;profile=created;}else profile=data;
}
async function refreshChats(){
  const {data:members,error}=await supabase.from("conversation_members").select("conversation_id,conversations(id,created_at)").eq("user_id",user.id);
  if(error) return notify(error.message);
  const list=$("chatList");list.innerHTML="";
  for(const row of members||[]){
    const id=row.conversation_id;
    const {data:others}=await supabase.from("conversation_members").select("profiles(username)").eq("conversation_id",id).neq("user_id",user.id);
    const title=(others||[]).map(x=>x.profiles?.username).filter(Boolean).join(", ")||"Избранное";
    const b=document.createElement("button");b.className="chatitem";b.innerHTML=`<strong>${escapeText(title)}</strong><span>Открыть переписку</span>`;b.onclick=()=>openConversation(id,title,b);list.append(b);
  }
  if(!list.children.length)list.innerHTML='<div class="empty">Пока нет чатов. Введи username друга выше.</div>';
}
async function openConversation(id,title,button){
  activeConversation=id;document.querySelectorAll(".chatitem").forEach(x=>x.classList.remove("active"));button?.classList.add("active");
  $("chatTitle").textContent=title;$("chatSubtitle").textContent="Участники чата могут читать сообщения";$("message").disabled=false;$("send").disabled=false;
  if(realtimeChannel)await supabase.removeChannel(realtimeChannel);
  await loadMessages();
  realtimeChannel=supabase.channel("messages-"+id).on("postgres_changes",{event:"INSERT",schema:"public",table:"messages",filter:`conversation_id=eq.${id}`},payload=>renderMessage(payload.new)).subscribe();
}
async function loadMessages(){
  $("messages").innerHTML="";
  const {data,error}=await supabase.from("messages").select("id,sender_id,body,created_at").eq("conversation_id",activeConversation).order("created_at").limit(100);
  if(error)return notify(error.message);
  (data||[]).forEach(renderMessage);
}
function renderMessage(m){
  if(document.querySelector(`[data-message="${m.id}"]`))return;
  const d=document.createElement("div");d.className="bubble"+(m.sender_id===user.id?" mine":"");d.dataset.message=m.id;
  const date=new Date(m.created_at);d.innerHTML=`${escapeText(m.body)}<small>${date.toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}</small>`;
  $("messages").append(d);$("messages").scrollTop=$("messages").scrollHeight;
}
async function startChat(){
  const username=$("friend").value.trim().toLowerCase();if(!username)return;
  if(username===profile.username)return notify("Нельзя начать чат с самим собой.");
  const {data:friend,error}=await supabase.from("profiles").select("id,username").eq("username",username).maybeSingle();
  if(error||!friend)return notify("Пользователь не найден.");
  const {data:mine}=await supabase.from("conversation_members").select("conversation_id").eq("user_id",user.id);
  for(const row of mine||[]){
    const {data:match}=await supabase.from("conversation_members").select("user_id").eq("conversation_id",row.conversation_id).eq("user_id",friend.id).maybeSingle();
    if(match){await refreshChats();const b=[...$("chatList").children].find(x=>x.textContent.includes(friend.username));return openConversation(row.conversation_id,friend.username,b);}
  }
  const {data:conv,error:e}=await supabase.from("conversations").insert({created_by:user.id}).select().single();
  if(e)return notify(e.message);
  const {error:me}=await supabase.from("conversation_members").insert([{conversation_id:conv.id,user_id:user.id},{conversation_id:conv.id,user_id:friend.id}]);
  if(me)return notify(me.message);
  await refreshChats();const b=$("chatList").lastElementChild;await openConversation(conv.id,friend.username,b);$("friend").value="";
}
async function sendMessage(event){
  event?.preventDefault();const body=$("message").value.trim();if(!body||!activeConversation)return;
  $("send").disabled=true;
  const {error}=await supabase.from("messages").insert({conversation_id:activeConversation,sender_id:user.id,body});
  $("send").disabled=false;if(error)return notify(error.message);$("message").value="";
}
async function boot(){
  supabase=createClient(SUPABASE_URL,SUPABASE_ANON_KEY);
  const {data:{session}}=await supabase.auth.getSession();
  if(session){user=session.user;try{await loadProfile();showApp();await refreshChats()}catch(e){notify(e.message)}}
  supabase.auth.onAuthStateChange(async(_event,session)=>{if(!session){user=null;profile=null;showAuth();return;}user=session.user;try{await loadProfile();showApp();await refreshChats()}catch(e){notify(e.message)}});
}
$("signup").onclick=async()=>{const email=$("email").value.trim(),password=$("password").value;const {error}=await supabase.auth.signUp({email,password});if(error)notify(error.message);else notify("Проверь почту для подтверждения регистрации.");};
$("login").onclick=async()=>{const {error}=await supabase.auth.signInWithPassword({email:$("email").value.trim(),password:$("password").value});if(error)notify(error.message);};
$("logout").onclick=async()=>{await supabase.auth.signOut();};
$("startChat").onclick=startChat;$("sendForm").onsubmit=sendMessage;
boot();
