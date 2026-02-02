// -------------------------
// Small API helper
// -------------------------
async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    credentials: "include",
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.error || "Request failed";
    throw new Error(msg);
  }
  return data;
}

function qs(sel){ return document.querySelector(sel); }
function qsa(sel){ return Array.from(document.querySelectorAll(sel)); }

function routeLabel(r){ return r==="us-to-gm" ? "US → Gambia" : "Gambia → US"; }
function roleLabel(r){ return r==="carrier" ? "Carrier (traveling)" : "Sender (needs carrier)"; }
function safeText(v){ return (v === undefined || v === null || v === "") ? "—" : String(v); }

function formatDate(dateStr){
  if(!dateStr) return "—";
  const d = new Date(dateStr);
  if(Number.isNaN(d.getTime())) return safeText(dateStr);
  return d.toLocaleDateString(undefined, { year:"numeric", month:"short", day:"numeric" });
}
function money(v){
  if(v === undefined || v === null || v === "") return "—";
  const n = Number(v);
  if(Number.isNaN(n)) return safeText(v);
  return `$${n.toFixed(0)}`;
}

// -------------------------
// Burger menu
// -------------------------
const burgerBtn = qs("#burgerBtn");
const dropdownMenu = qs("#dropdownMenu");
burgerBtn.addEventListener("click", () => {
  const isOpen = dropdownMenu.classList.toggle("open");
  burgerBtn.setAttribute("aria-expanded", String(isOpen));
});
document.addEventListener("click", (e) => {
  if (!dropdownMenu.contains(e.target) && !burgerBtn.contains(e.target)) {
    dropdownMenu.classList.remove("open");
    burgerBtn.setAttribute("aria-expanded", "false");
  }
});

// -------------------------
// Global state
// -------------------------
let me = null;

let limit = 6;
let offset = 0;
let total = 0;

let selectedListing = null;

// Messages state
let selectedThreadId = null;
let selectedOtherUserId = null;

// -------------------------
// Listings UI elements
// -------------------------
const grid = qs("#cardsGrid");
const routeFilter = qs("#routeFilter");
const typeFilter = qs("#typeFilter");
const searchInput = qs("#searchInput");
const sortSelect = qs("#sortSelect");
const listingsStatus = qs("#listingsStatus");
const emptyState = qs("#emptyState");
const loadMoreBtn = qs("#loadMoreBtn");
const clearFiltersBtn = qs("#clearFiltersBtn");
const emptyClearBtn = qs("#emptyClearBtn");

// -------------------------
// Modals
// -------------------------
function openBackdrop(id){ qs(id).classList.add("open"); qs(id).setAttribute("aria-hidden","false"); }
function closeBackdrop(id){ qs(id).classList.remove("open"); qs(id).setAttribute("aria-hidden","true"); }

// Details modal
const detailsBackdrop = qs("#detailsBackdrop");
const detailsCloseBtn = qs("#detailsCloseBtn");
const detailsTitle = qs("#detailsTitle");
const detailsBody = qs("#detailsBody");
const contactBtn = qs("#contactBtn");
const reportListingBtn = qs("#reportListingBtn");

// Auth modal
const authBackdrop = qs("#authBackdrop");
const authCloseBtn = qs("#authCloseBtn");
const tabLogin = qs("#tabLogin");
const tabSignup = qs("#tabSignup");
const loginForm = qs("#loginForm");
const signupForm = qs("#signupForm");
const authMsg = qs("#authMsg");

// Post chooser & form
const postChooserBackdrop = qs("#postChooserBackdrop");
const postBackdrop = qs("#postBackdrop");
const postForm = qs("#postForm");
const postMsg = qs("#postMsg");
const postRole = qs("#postRole");

// My posts
const myPostsBackdrop = qs("#myPostsBackdrop");
const myPostsBody = qs("#myPostsBody");

// Messages modal
const messagesBackdrop = qs("#messagesBackdrop");
const threadsList = qs("#threadsList");
const chatHead = qs("#chatHead");
const chatBody = qs("#chatBody");
const chatSendForm = qs("#chatSendForm");
const chatInput = qs("#chatInput");
const msgSys = qs("#msgSys");
const unreadPill = qs("#unreadPill");
const reportUserBtn = qs("#reportUserBtn");
const blockUserBtn = qs("#blockUserBtn");

// Buttons
const openAuthBtn = qs("#openAuthBtn");
const openPostChooserBtn = qs("#openPostChooserBtn");
const heroPostBtn = qs("#heroPostBtn");
const openMyPostsBtn = qs("#openMyPostsBtn");
const openMessagesBtn = qs("#openMessagesBtn");
const logoutBtn = qs("#logoutBtn");

// Close handlers
detailsCloseBtn.addEventListener("click", ()=> closeBackdrop("#detailsBackdrop"));
detailsBackdrop.addEventListener("click", (e)=> { if(e.target===detailsBackdrop) closeBackdrop("#detailsBackdrop"); });

authCloseBtn.addEventListener("click", ()=> closeBackdrop("#authBackdrop"));
authBackdrop.addEventListener("click", (e)=> { if(e.target===authBackdrop) closeBackdrop("#authBackdrop"); });

qs("#postChooserCloseBtn").addEventListener("click", ()=> closeBackdrop("#postChooserBackdrop"));
qs("#postChooserBackdrop").addEventListener("click", (e)=> { if(e.target===qs("#postChooserBackdrop")) closeBackdrop("#postChooserBackdrop"); });

qs("#postCloseBtn").addEventListener("click", ()=> closeBackdrop("#postBackdrop"));
qs("#postBackdrop").addEventListener("click", (e)=> { if(e.target===qs("#postBackdrop")) closeBackdrop("#postBackdrop"); });

qs("#myPostsCloseBtn").addEventListener("click", ()=> closeBackdrop("#myPostsBackdrop"));
qs("#myPostsBackdrop").addEventListener("click", (e)=> { if(e.target===qs("#myPostsBackdrop")) closeBackdrop("#myPostsBackdrop"); });

qs("#messagesCloseBtn").addEventListener("click", ()=> closeBackdrop("#messagesBackdrop"));
qs("#messagesBackdrop").addEventListener("click", (e)=> { if(e.target===qs("#messagesBackdrop")) closeBackdrop("#messagesBackdrop"); });

document.addEventListener("keydown", (e)=> {
  if(e.key === "Escape"){
    ["#detailsBackdrop","#authBackdrop","#postChooserBackdrop","#postBackdrop","#myPostsBackdrop","#messagesBackdrop"]
      .forEach(closeBackdrop);
  }
});

// -------------------------
// Auth UI
// -------------------------
function setAuthTab(which){
  if(which === "login"){
    tabLogin.classList.add("active");
    tabSignup.classList.remove("active");
    loginForm.classList.remove("hidden");
    signupForm.classList.add("hidden");
  }else{
    tabSignup.classList.add("active");
    tabLogin.classList.remove("active");
    signupForm.classList.remove("hidden");
    loginForm.classList.add("hidden");
  }
  authMsg.textContent = "";
}
tabLogin.addEventListener("click", ()=> setAuthTab("login"));
tabSignup.addEventListener("click", ()=> setAuthTab("signup"));

openAuthBtn.addEventListener("click", ()=> openBackdrop("#authBackdrop"));

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  try{
    const email = qs("#loginEmail").value.trim();
    const password = qs("#loginPassword").value;
    const r = await api("/api/auth/login", { method:"POST", body: JSON.stringify({ email, password }) });
    me = r.user;
    authMsg.textContent = "Logged in!";
    await refreshUnread();
    closeBackdrop("#authBackdrop");
  }catch(err){
    authMsg.textContent = err.message;
  }
});

signupForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  try{
    const name = qs("#signupName").value.trim();
    const email = qs("#signupEmail").value.trim();
    const password = qs("#signupPassword").value;
    const r = await api("/api/auth/signup", { method:"POST", body: JSON.stringify({ name, email, password }) });
    me = r.user;
    authMsg.textContent = "Account created!";
    await refreshUnread();
    closeBackdrop("#authBackdrop");
  }catch(err){
    authMsg.textContent = err.message;
  }
});

logoutBtn.addEventListener("click", async ()=> {
  try{
    await api("/api/auth/logout", { method:"POST" });
  }catch(_){}
  me = null;
  unreadPill.textContent = "0";
});

// -------------------------
// Listings: Filters -> URL (shareable)
// -------------------------
function getFilters(){
  return {
    route: routeFilter.value,
    role: typeFilter.value,
    q: searchInput.value.trim(),
    sort: sortSelect.value
  };
}
function applyFiltersToURL(){
  const f = getFilters();
  const params = new URLSearchParams();
  if(f.route !== "all") params.set("route", f.route);
  if(f.role !== "all") params.set("role", f.role);
  if(f.q) params.set("q", f.q);
  if(f.sort !== "newest") params.set("sort", f.sort);
  history.replaceState(null, "", `${location.pathname}?${params.toString()}`);
}
function loadFiltersFromURL(){
  const params = new URLSearchParams(location.search);
  routeFilter.value = params.get("route") || "all";
  typeFilter.value = params.get("role") || "all";
  searchInput.value = params.get("q") || "";
  sortSelect.value = params.get("sort") || "newest";
}

function clearFilters(){
  routeFilter.value = "all";
  typeFilter.value = "all";
  searchInput.value = "";
  sortSelect.value = "newest";
  offset = 0;
  grid.innerHTML = "";
  applyFiltersToURL();
  loadListings(true);
}
clearFiltersBtn.addEventListener("click", clearFilters);
emptyClearBtn.addEventListener("click", clearFilters);

// Filters events
[routeFilter, typeFilter, sortSelect].forEach(el=>{
  el.addEventListener("change", () => {
    offset = 0;
    grid.innerHTML = "";
    applyFiltersToURL();
    loadListings(true);
  });
});
searchInput.addEventListener("input", () => {
  offset = 0;
  grid.innerHTML = "";
  applyFiltersToURL();
  // debounce-like simple delay
  window.clearTimeout(window.__t);
  window.__t = window.setTimeout(()=> loadListings(true), 250);
});

// -------------------------
// Listings: Load from DB + pagination
// -------------------------
async function loadListings(reset=false){
  const f = getFilters();
  const params = new URLSearchParams({
    route: f.route,
    role: f.role,
    q: f.q,
    sort: f.sort,
    limit: String(limit),
    offset: String(offset)
  });

  const data = await api(`/api/listings?${params.toString()}`);
  total = data.total;

  if(reset){
    listingsStatus.textContent = "";
  }

  const listings = data.listings || [];

  if(offset === 0){
    grid.innerHTML = "";
  }

  if(listings.length === 0 && offset === 0){
    emptyState.style.display = "block";
    listingsStatus.textContent = "0 listing(s) found";
    loadMoreBtn.style.display = "none";
    return;
  }else{
    emptyState.style.display = "none";
  }

  listingsStatus.textContent = `${Math.min(offset + listings.length, total)} / ${total} listing(s)`;

  grid.insertAdjacentHTML("beforeend", listings.map(renderCard).join(""));

  // attach handlers
  qsa("[data-details]").forEach(btn => {
    btn.onclick = () => openDetails(btn.getAttribute("data-details"));
  });
  qsa("[data-contact]").forEach(btn => {
    btn.onclick = () => startContact(btn.getAttribute("data-contact"));
  });

  const shown = offset + listings.length;
  loadMoreBtn.style.display = (shown < total) ? "inline-flex" : "none";
}

function renderCard(l){
  return `
    <article class="card ${l.route}">
      <div class="card-top">
        <span class="badge">${routeLabel(l.route)}</span>
        <span class="tiny muted">${roleLabel(l.role)}</span>
      </div>

      <h3>${safeText(l.title)}</h3>

      <div class="meta">
        <div class="meta-row"><span>From</span><b>${safeText(l.from_city)}</b></div>
        <div class="meta-row"><span>To</span><b>${safeText(l.to_city)}</b></div>
        <div class="meta-row"><span>Deadline</span><b>${formatDate(l.deadline)}</b></div>
      </div>

      <div class="card-actions">
        <button class="btn btn-ghost" data-details="${l.id}">View Details</button>
        <button class="btn btn-primary" data-contact="${l.id}">Contact</button>
      </div>
    </article>
  `;
}

loadMoreBtn.addEventListener("click", async ()=> {
  offset += limit;
  await loadListings(false);
});

// -------------------------
// Details modal
// -------------------------
async function openDetails(listingId){
  const data = await api(`/api/listings/${listingId}`);
  selectedListing = data.listing;

  detailsTitle.textContent = safeText(selectedListing.title);

  const photos = selectedListing.photos || [];
  const photoHtml = photos.length
    ? `<div class="modal-photos">${photos.slice(0,6).map(src => `<img src="${src}" alt="Listing photo">`).join("")}</div>`
    : `<div class="kv"><b>Photos</b><span>No photos uploaded</span></div>`;

  detailsBody.innerHTML = `
    ${photoHtml}
    <div class="modal-grid">
      <div class="kv"><b>Route</b><span>${routeLabel(selectedListing.route)}</span></div>
      <div class="kv"><b>Type</b><span>${roleLabel(selectedListing.role)}</span></div>

      <div class="kv"><b>Item type</b><span>${safeText(selectedListing.item_type)}</span></div>
      <div class="kv"><b>Price</b><span>${money(selectedListing.price)}</span></div>

      <div class="kv"><b>Weight</b><span>${safeText(selectedListing.weight)}</span></div>
      <div class="kv"><b>Size</b><span>${safeText(selectedListing.size)}</span></div>

      <div class="kv"><b>From</b><span>${safeText(selectedListing.from_city)}</span></div>
      <div class="kv"><b>To</b><span>${safeText(selectedListing.to_city)}</span></div>

      <div class="kv"><b>Deadline</b><span>${formatDate(selectedListing.deadline)}</span></div>
      <div class="kv"><b>Travel date</b><span>${formatDate(selectedListing.travel_date)}</span></div>

      <div class="kv"><b>Pickup</b><span>${safeText(selectedListing.pickup)}</span></div>
      <div class="kv"><b>Drop-off</b><span>${safeText(selectedListing.dropoff)}</span></div>

      <div class="kv" style="grid-column:1/-1"><b>Notes</b><span>${safeText(selectedListing.notes)}</span></div>
    </div>
  `;

  openBackdrop("#detailsBackdrop");
}

contactBtn.addEventListener("click", async ()=>{
  if(!selectedListing) return;
  await startContact(selectedListing.id);
});

reportListingBtn.addEventListener("click", async ()=>{
  if(!selectedListing) return;
  if(!me){
    openBackdrop("#authBackdrop");
    return;
  }
  const reason = prompt("Why are you reporting this listing? (ex: scam, prohibited item)");
  if(!reason) return;
  try{
    await api("/api/reports", {
      method:"POST",
      body: JSON.stringify({ target_type:"listing", target_id: selectedListing.id, reason })
    });
    alert("Report submitted. Thank you.");
  }catch(err){
    alert(err.message);
  }
});

// -------------------------
// Post chooser + post form
// -------------------------
function openPostChooser(){
  if(!me){
    openBackdrop("#authBackdrop");
    return;
  }
  openBackdrop("#postChooserBackdrop");
}
openPostChooserBtn.addEventListener("click", openPostChooser);
heroPostBtn.addEventListener("click", openPostChooser);

qs("#openPostSenderBtn").addEventListener("click", ()=>{
  openPostForm("sender");
});
qs("#openPostCarrierBtn").addEventListener("click", ()=>{
  openPostForm("carrier");
});

function openPostForm(role){
  if(!me){
    openBackdrop("#authBackdrop");
    return;
  }
  closeBackdrop("#postChooserBackdrop");

  postRole.value = role;
  qs("#postTitle").textContent = role === "sender" ? "Post an item (Sender)" : "Post a trip (Carrier)";
  // hint: sender -> deadline, carrier -> travel_date
  qs("#postDeadline").disabled = false;
  qs("#postTravelDate").disabled = false;

  // Optional UX: emphasize one field
  if(role === "sender"){
    qs("#postDeadline").placeholder = "Deadline";
  }else{
    qs("#postTravelDate").placeholder = "Travel date";
  }

  postMsg.textContent = "";
  postForm.reset();
  // keep role
  postRole.value = role;

  openBackdrop("#postBackdrop");
}

postForm.addEventListener("submit", async (e)=>{
  e.preventDefault();
  if(!me){
    openBackdrop("#authBackdrop");
    return;
  }
  postMsg.textContent = "";

  const payload = {
    role: postRole.value,
    route: qs("#postRoute").value,
    title: qs("#postTitleInput").value.trim(),
    item_type: qs("#postItemType").value.trim(),
    from_city: qs("#postFromCity").value.trim(),
    to_city: qs("#postToCity").value.trim(),
    weight: qs("#postWeight").value.trim(),
    size: qs("#postSize").value.trim(),
    deadline: qs("#postDeadline").value,
    travel_date: qs("#postTravelDate").value,
    price: qs("#postPrice").value,
    pickup: qs("#postPickup").value.trim(),
    dropoff: qs("#postDropoff").value.trim(),
    notes: qs("#postNotes").value.trim(),
    photos: [qs("#postPhotoUrl").value.trim()].filter(Boolean)
  };

  // simple validation on client side too
  if(payload.title.length < 4) return postMsg.textContent = "Title is too short.";
  if(payload.item_type.length < 2) return postMsg.textContent = "Item type is required.";
  if(payload.from_city.length < 2 || payload.to_city.length < 2) return postMsg.textContent = "From/To city required.";

  try{
    await api("/api/listings", { method:"POST", body: JSON.stringify(payload) });
    postMsg.textContent = "Posted!";
    closeBackdrop("#postBackdrop");
    // refresh listings
    offset = 0;
    await loadListings(true);
  }catch(err){
    postMsg.textContent = err.message;
  }
});

// -------------------------
// My posts
// -------------------------
openMyPostsBtn.addEventListener("click", async ()=>{
  if(!me){
    openBackdrop("#authBackdrop");
    return;
  }
  const data = await api("/api/my/listings");
  const list = data.listings || [];
  myPostsBody.innerHTML = list.length ? list.map(l => `
    <div class="kv">
      <b>${safeText(l.title)}</b>
      <span>${routeLabel(l.route)} • ${roleLabel(l.role)} • ${safeText(l.from_city)} → ${safeText(l.to_city)}</span>
    </div>
  `).join("") : `<div class="muted">No posts yet.</div>`;
  openBackdrop("#myPostsBackdrop");
});

// -------------------------
// Messaging (threads + chat)
// -------------------------
openMessagesBtn.addEventListener("click", async ()=>{
  if(!me){
    openBackdrop("#authBackdrop");
    return;
  }
  await openMessagesUI();
});

async function refreshUnread(){
  if(!me){
    unreadPill.textContent = "0";
    return;
  }
  const data = await api("/api/threads");
  const threads = data.threads || [];
  const totalUnread = threads.reduce((sum,t)=> sum + (t.unread || 0), 0);
  unreadPill.textContent = String(totalUnread);
}

async function openMessagesUI(){
  selectedThreadId = null;
  selectedOtherUserId = null;
  chatHead.textContent = "Select a conversation";
  chatBody.innerHTML = "";
  msgSys.textContent = "";
  chatInput.value = "";

  await loadThreads();
  openBackdrop("#messagesBackdrop");
}

async function loadThreads(){
  const data = await api("/api/threads");
  const threads = data.threads || [];

  const totalUnread = threads.reduce((sum,t)=> sum + (t.unread || 0), 0);
  unreadPill.textContent = String(totalUnread);

  threadsList.innerHTML = threads.length ? threads.map(t => {
    const other = t.other_user ? t.other_user.name : "Unknown";
    const last = t.last_message ? t.last_message.body : "(no messages yet)";
    const unreadBadge = (t.unread > 0) ? `<span class="badge-unread">${t.unread}</span>` : "";
    return `
      <div class="thread" data-thread="${t.id}" data-other="${t.other_user ? t.other_user.id : ""}">
        <b>${safeText(t.listing_title)} ${unreadBadge}</b>
        <div class="muted">${safeText(other)} • ${safeText(last).slice(0,40)}...</div>
      </div>
    `;
  }).join("") : `<div class="muted" style="padding:12px;">No conversations yet.</div>`;

  qsa(".thread").forEach(el=>{
    el.addEventListener("click", async ()=>{
      qsa(".thread").forEach(x=> x.classList.remove("active"));
      el.classList.add("active");

      selectedThreadId = Number(el.getAttribute("data-thread"));
      selectedOtherUserId = Number(el.getAttribute("data-other")) || null;

      await loadChat(selectedThreadId);
      await refreshUnread();
    });
  });
}

async function loadChat(threadId){
  const data = await api(`/api/threads/${threadId}/messages`);
  const msgs = data.messages || [];

  chatHead.textContent = `Conversation #${threadId}`;
  chatBody.innerHTML = msgs.map(m => {
    const mine = me && (m.sender_id === me.id);
    return `
      <div class="bubble ${mine ? "me" : ""}">
        <div>${safeText(m.body)}</div>
        <span class="tiny muted">${safeText(m.sender_name)} • ${new Date(m.created_at).toLocaleString()}</span>
      </div>
    `;
  }).join("");

  chatBody.scrollTop = chatBody.scrollHeight;
}

chatSendForm.addEventListener("submit", async (e)=>{
  e.preventDefault();
  if(!me) return openBackdrop("#authBackdrop");
  if(!selectedThreadId) return;

  const body = chatInput.value.trim();
  if(!body) return;
  chatInput.value = "";

  try{
    await api(`/api/threads/${selectedThreadId}/messages`, { method:"POST", body: JSON.stringify({ body }) });
    await loadChat(selectedThreadId);
    await loadThreads();
  }catch(err){
    msgSys.textContent = err.message;
  }
});

async function startContact(listingId){
  if(!me){
    openBackdrop("#authBackdrop");
    return;
  }
  try{
    const r = await api("/api/threads/open", { method:"POST", body: JSON.stringify({ listing_id: listingId }) });
    // open messages modal and focus the thread
    await openMessagesUI();
    // select it
    selectedThreadId = r.thread.id;
    await loadChat(selectedThreadId);
    await loadThreads();
  }catch(err){
    alert(err.message);
  }
}

// report user / block user buttons
reportUserBtn.addEventListener("click", async ()=>{
  if(!me || !selectedOtherUserId) return;
  const reason = prompt("Why are you reporting this user? (ex: scam, harassment)");
  if(!reason) return;
  try{
    await api("/api/reports", {
      method:"POST",
      body: JSON.stringify({ target_type:"user", target_id: selectedOtherUserId, reason })
    });
    alert("Report submitted.");
  }catch(err){
    alert(err.message);
  }
});

blockUserBtn.addEventListener("click", async ()=>{
  if(!me || !selectedOtherUserId) return;
  if(!confirm("Block this user? You will not be able to message each other.")) return;
  try{
    await api("/api/blocks", {
      method:"POST",
      body: JSON.stringify({ blocked_id: selectedOtherUserId })
    });
    alert("User blocked.");
    await loadThreads();
    chatBody.innerHTML = "";
  }catch(err){
    alert(err.message);
  }
});

// -------------------------
// Startup
// -------------------------
async function boot(){
  loadFiltersFromURL();
  applyFiltersToURL();

  try{
    const r = await api("/api/auth/me");
    me = r.user;
  }catch(_){ me = null; }

  offset = 0;
  await loadListings(true);
  await refreshUnread();
}
boot();

