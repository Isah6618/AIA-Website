const $ = (s) => document.querySelector(s);
const authView = $("#auth-view"), appView = $("#app-view");
let token = localStorage.getItem("aia_token");
let currentUser = null;
let socket = null;

function showMessage(el, text, ok=false) { el.textContent = text || ""; el.classList.toggle("ok", ok); }
function api(path, options={}) {
  return fetch(path, {
    ...options,
    headers: { "Content-Type":"application/json", ...(token ? {Authorization:`Bearer ${token}`} : {}), ...(options.headers||{}) }
  }).then(async r => { const data=await r.json().catch(()=>({})); if(!r.ok) throw new Error(data.error||"Something went wrong."); return data; });
}
function setTab(tab) {
  document.querySelectorAll(".tab").forEach(b=>b.classList.toggle("active",b.dataset.tab===tab));
  $("#login-form").classList.toggle("hidden",tab!=="login");
  $("#register-form").classList.toggle("hidden",tab!=="register");
  showMessage($("#auth-message"),"");
}
document.querySelectorAll(".tab").forEach(b=>b.addEventListener("click",()=>setTab(b.dataset.tab)));
$("#login-form").addEventListener("submit", async e=>{
  e.preventDefault(); const f=new FormData(e.target);
  try { const d=await api("/api/login",{method:"POST",body:JSON.stringify(Object.fromEntries(f))}); token=d.token; localStorage.setItem("aia_token",token); await enterApp(d.user); }
  catch(err){showMessage($("#auth-message"),err.message);}
});
$("#register-form").addEventListener("submit", async e=>{
  e.preventDefault(); const f=new FormData(e.target);
  try { const d=await api("/api/register",{method:"POST",body:JSON.stringify(Object.fromEntries(f))}); token=d.token; localStorage.setItem("aia_token",token); await enterApp(d.user); }
  catch(err){showMessage($("#auth-message"),err.message);}
});
async function enterApp(user) {
  currentUser=user; authView.classList.add("hidden"); appView.classList.remove("hidden");
  $("#top-user").textContent=user.name; $("#top-user").classList.remove("hidden");
  $("#side-name").textContent=user.name; $("#avatar").textContent=user.name.charAt(0).toUpperCase();
  if(socket) socket.disconnect();
  socket=io({auth:{token}});
  socket.on("new-message", addMessage);
  await loadMessages(); await loadMeetings();
}
function leaveApp(){ if(socket)socket.disconnect(); token=null; currentUser=null; localStorage.removeItem("aia_token"); appView.classList.add("hidden"); authView.classList.remove("hidden"); $("#top-user").classList.add("hidden"); }
$("#logout").addEventListener("click",leaveApp);
document.querySelectorAll(".nav").forEach(b=>b.addEventListener("click",()=>{
  document.querySelectorAll(".nav").forEach(x=>x.classList.toggle("active",x===b));
  document.querySelectorAll(".page").forEach(x=>x.classList.add("hidden"));
  $("#page-"+b.dataset.page).classList.remove("hidden");
}));
function addMessage(m){
  const box=$("#messages"); if(box.querySelector(".empty"))box.innerHTML="";
  if(box.querySelector(`[data-id="${m.id}"]`))return;
  const el=document.createElement("div"); el.className="message"+(currentUser&&m.user_id===currentUser.id?" mine":""); el.dataset.id=m.id;
  const name=document.createElement("strong"); name.textContent=m.user_name;
  const body=document.createElement("div"); body.textContent=m.body;
  const time=document.createElement("small"); time.textContent=new Date(m.created_at+"Z").toLocaleString();
  el.append(name,body,time); box.append(el); box.scrollTop=box.scrollHeight;
}
async function loadMessages(){try{const d=await api("/api/messages");$("#messages").innerHTML="";if(!d.messages.length)$("#messages").innerHTML='<div class="empty">No messages yet. Start the conversation!</div>';d.messages.forEach(addMessage);}catch(e){leaveApp();}}
$("#chat-form").addEventListener("submit",async e=>{e.preventDefault();const input=$("#chat-input");const body=input.value.trim();if(!body)return;try{await api("/api/messages",{method:"POST",body:JSON.stringify({body})});input.value="";}catch(err){alert(err.message);}});
function aiBubble(text,who){const el=document.createElement("div");el.className="ai-bubble "+who;el.textContent=text;$("#ai-messages").append(el);$("#ai-messages").scrollTop=$("#ai-messages").scrollHeight;}
$("#ai-form").addEventListener("submit",async e=>{
  e.preventDefault();const input=$("#ai-input"),message=input.value.trim();if(!message)return;
  input.value="";aiBubble(message,"user");const waiting=document.createElement("div");waiting.className="ai-bubble";waiting.textContent="AIA is thinking…";$("#ai-messages").append(waiting);
  try{const d=await api("/api/ai",{method:"POST",body:JSON.stringify({message})});waiting.textContent=d.answer;}
  catch(err){waiting.textContent=err.message;}
});
async function loadMeetings(){try{const d=await api("/api/meetings");const box=$("#meeting-list");box.innerHTML="";if(!d.meetings.length){box.innerHTML='<p class="muted">No meetings scheduled yet.</p>';return;}d.meetings.forEach(m=>{const item=document.createElement("div");item.className="meeting-item";const title=document.createElement("strong");title.textContent=m.title;const date=document.createElement("small");date.textContent=new Date(m.meeting_time).toLocaleString()+" · "+(m.meeting_type==="private"?"Private call":"Group call");const link=document.createElement("a");link.className="meeting-link";link.href=m.meeting_link;link.target="_blank";link.rel="noopener noreferrer";link.textContent="Join video meeting →";const copy=document.createElement("button");copy.className="copy-link";copy.type="button";copy.textContent="Copy invite link";copy.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(m.meeting_link);copy.textContent="Copied!";}catch{copy.textContent="Copy unavailable";}});item.append(title,date,link,copy);box.append(item);});}catch(e){$("#meeting-list").textContent=e.message;}}
$("#meeting-form").addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.target);try{await api("/api/meetings",{method:"POST",body:JSON.stringify(Object.fromEntries(f))});e.target.reset();showMessage($("#meeting-message"),"Meeting scheduled successfully.",true);await loadMeetings();}catch(err){showMessage($("#meeting-message"),err.message);}});
async function startCall(type){
  try{const d=await api("/api/calls",{method:"POST",body:JSON.stringify({meeting_type:type})});window.open(d.meeting_link,"_blank","noopener");}
  catch(err){alert(err.message);}
}
$("#start-private").addEventListener("click",()=>startCall("private"));
$("#start-group").addEventListener("click",()=>startCall("group"));
$("#year").textContent=new Date().getFullYear();
if(token){api("/api/me").then(d=>enterApp(d.user)).catch(leaveApp);}
