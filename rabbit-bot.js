/* 兔兔小幫手：浮動 AI 機器人。
 * 照片與問題送到 Supabase Edge Function「rabbit-bot」，由伺服器端呼叫 AI 模型；
 * API 金鑰只存在 Supabase secrets，不會出現在前端。 */
(() => {
  const COLORS = [
    { id: 'brown', label: '棕色' },
    { id: 'white', label: '白色' },
    { id: 'gray', label: '灰色' },
    { id: 'black', label: '黑色' },
  ];
  const MODES = {
    chat: { label: '飼養問答', hint: '問我兔子的飲食、照顧、行為問題', suggest: ['兔子一天要吃多少牧草？', '兔子不吃東西怎麼辦？', '怎麼幫兔子剪指甲？'] },
    wound: { label: '傷口觀察', hint: '上傳傷口照片，並說明受傷幾天、是否已看過獸醫', suggest: ['上傳傷口照片', '兔子的傷口受傷 3 天了，有在擦藥'] },
    breed: { label: '品種辨識', hint: '上傳兔子照片，我來猜品種並說明特色與飼養重點', suggest: ['上傳兔子照片'] },
  };
  const STORE = 'lobit-bot-color';
  const MAX_TURNS = 12;
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get() { try { return localStorage.getItem(STORE); } catch { return null; } },
    set(v) { try { localStorage.setItem(STORE, v); } catch { /* 無痕模式等情況，忽略 */ } },
  };
  let color = COLORS.some((c) => c.id === store.get()) ? store.get() : 'brown';
  let mode = 'chat';
  let pendingImage = null; // { data, media_type, url }
  let history = []; // { role, text, image? }
  let busy = false;

  const bunnyFace = `
    <g stroke="var(--rb-line)" stroke-width="1.2">
      <ellipse cx="22.5" cy="17" rx="6.4" ry="15" fill="var(--rb-fur)" transform="rotate(-10 22.5 17)"/>
      <ellipse cx="41.5" cy="17" rx="6.4" ry="15" fill="var(--rb-fur)" transform="rotate(10 41.5 17)"/>
    </g>
    <ellipse cx="22.8" cy="18" rx="3.1" ry="11" fill="var(--rb-ear)" transform="rotate(-10 22.8 18)"/>
    <ellipse cx="41.2" cy="18" rx="3.1" ry="11" fill="var(--rb-ear)" transform="rotate(10 41.2 18)"/>
    <ellipse cx="32" cy="41" rx="21" ry="19" fill="var(--rb-fur)" stroke="var(--rb-line)" stroke-width="1.2"/>
    <ellipse cx="32" cy="49" rx="12" ry="8.5" fill="var(--rb-belly)"/>
    <ellipse cx="17.5" cy="46" rx="4" ry="2.6" fill="var(--rb-ear)" opacity=".55"/>
    <ellipse cx="46.5" cy="46" rx="4" ry="2.6" fill="var(--rb-ear)" opacity=".55"/>
    <ellipse cx="23.5" cy="38.5" rx="3.3" ry="3.8" fill="var(--rb-eye)"/>
    <ellipse cx="40.5" cy="38.5" rx="3.3" ry="3.8" fill="var(--rb-eye)"/>
    <circle cx="24.6" cy="37.1" r="1.2" fill="#fff"/><circle cx="41.6" cy="37.1" r="1.2" fill="#fff"/>
    <path d="M29.6 45.2 h4.8 l-2.4 2.6z" fill="#E58C8A"/>
    <path d="M32 47.8 v2 M32 49.8 q-2.6 2.2 -4.6 .4 M32 49.8 q2.6 2.2 4.6 .4" fill="none" stroke="var(--rb-shade)" stroke-width="1.3" stroke-linecap="round"/>
  `;
  const bunnyBody = `
    <path fill="var(--rb-belly)" d="M43,45 C43,38 53,37 55,43 C58,50 51,54 46,51 Z"/>
    <path fill="var(--rb-fur)" d="M18,51 C18,40 24,34 32,34 C41,34 47,41 47,51 C47,59 41,62 32,62 C22,62 18,58 18,51 Z"/>
    <path fill="var(--rb-belly)" d="M24,52 C24,46 27,43 32,43 C37,43 40,46 40,52 C40,57 37,59 32,59 C27,59 24,57 24,52 Z"/>
    <path fill="var(--rb-fur)" d="M18,55 C12,55 11,62 16,63 L28,63 C31,59 24,54 18,55 Z M46,55 C52,55 53,62 48,63 L36,63 C33,59 40,54 46,55 Z"/>
    <path fill="var(--rb-shade)" d="M20,43 C23,43 24,46 23,49 L21,52 C18,51 18,46 20,43 Z M44,43 C41,43 40,46 41,49 L43,52 C46,51 46,46 44,43 Z"/>
  `;
  const bunny = (color, full = false) => `<svg class="rb-bunny${full ? ' rb-bunny-full' : ''}" data-color="${color}" viewBox="0 0 64 64" aria-hidden="true">
    ${full ? bunnyBody + '<g transform="translate(8.64 0) scale(.73)">' + bunnyFace + '</g>' : bunnyFace}
  </svg>`;
  const icon = {
    palette: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.8 1.6-1.6 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5c0-4-4-7.4-9-7.4z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10.5" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    camera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12l16-8-6 16-2-7z"/></svg>',
  };

  // ---------- DOM ----------
  const fab = document.createElement('button');
  fab.id = 'rbFab';
  fab.type = 'button';
  fab.setAttribute('aria-label', '開啟兔兔小幫手');
  fab.setAttribute('aria-expanded', 'false');
  fab.setAttribute('aria-controls', 'rbPanel');
  fab.innerHTML = bunny(color) + bunny(color, true) + '<span class="rb-badge">問我</span>';

  const panel = document.createElement('section');
  panel.id = 'rbPanel';
  panel.hidden = true;
  panel.setAttribute('aria-label', '兔兔小幫手');
  panel.innerHTML = `
    <div class="rb-head">
      <span class="rb-head-icon">${bunny(color)}</span>
      <div class="rb-head-text"><b>兔兔小幫手</b><span>AI 回答僅供參考，不能取代獸醫</span></div>
      <button type="button" class="rb-iconbtn" id="rbColorBtn" aria-expanded="false" aria-controls="rbColors" aria-label="更換兔子顏色">${icon.palette}</button>
      <button type="button" class="rb-iconbtn" id="rbClose" aria-label="關閉">${icon.close}</button>
    </div>
    <div class="rb-colors" id="rbColors" role="radiogroup" aria-label="兔子顏色" hidden>
      <small>選擇小幫手顏色</small>
      ${COLORS.map((c) => `<button type="button" class="rb-swatch" role="radio" data-color="${c.id}" aria-checked="${c.id === color}">${bunny(c.id)}${c.label}</button>`).join('')}
      <a id="rbApplyOverlayColor" class="rb-apply-overlay" hidden>套用到浮動兔兔</a>
    </div>
    <div class="rb-modes rb-views" role="group" aria-label="兔兔問答方式">
      <button type="button" class="rb-mode" id="rbKnowledgeTab" aria-pressed="true">兔兔知識庫</button>
      <button type="button" class="rb-mode" id="rbAiTab" aria-pressed="false">AI 問答</button>
    </div>
    <section class="rb-knowledge" id="rbKnowledge" aria-label="兔兔知識庫">
      <label for="rbKnowledgeInput">搜尋照護問題</label>
      <input id="rbKnowledgeInput" type="search" placeholder="例如：不吃、便盆、傷口" maxlength="100">
      <p id="rbKnowledgeStatus" role="status"></p>
      <div id="rbKnowledgeResults"></div>
    </section>
    <div class="rb-ai-view" id="rbAiView" hidden>
    <div class="rb-modes" role="group" aria-label="問題類型">
      ${Object.entries(MODES).map(([k, m]) => `<button type="button" class="rb-mode" data-mode="${k}" aria-pressed="${k === mode}">${m.label}</button>`).join('')}
    </div>
    <p id="rbQuota" class="rb-note" role="status">每個瀏覽器累計可成功提問 3 次，剩餘次數待確認</p><div class="rb-log" id="rbLog" aria-live="polite"></div>
    <div class="rb-preview" id="rbPreview" hidden><img alt="待送出的照片"><span>照片已附上</span><button type="button" class="rb-iconbtn" id="rbClearImg" aria-label="移除照片">${icon.close}</button></div>
    <form class="rb-form" id="rbForm">
      <button type="button" class="rb-iconbtn" id="rbAttach" aria-label="上傳照片">${icon.camera}</button>
      <input type="file" id="rbFile" accept="image/*" hidden>
      <textarea id="rbInput" rows="1" maxlength="1500" placeholder="輸入問題…"></textarea>
      <button type="submit" class="rb-iconbtn rb-send" id="rbSend" aria-label="送出">${icon.send}</button>
    </form>
    <p class="rb-note">問題與照片會傳送至 Gemini；只接受兔子相關問題，無關或服務失敗不扣次數。AI 不能取代獸醫。</p></div>`;

  document.body.append(panel, fab);
  const $ = (s) => panel.querySelector(s);
  const log = $('#rbLog'), input = $('#rbInput'), file = $('#rbFile');

  let knowledge;
  let loadingKnowledge = false;
  const search = $('#rbKnowledgeInput');
  const status = $('#rbKnowledgeStatus');
  const results = $('#rbKnowledgeResults');

  function showKnowledge() {
    if (!knowledge) return;
    const terms = search.value.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
    const matches = knowledge.map((entry) => {
      const title = entry.question.toLocaleLowerCase();
      const keywords = [entry.category, ...entry.tags].join(' ').toLocaleLowerCase();
      const body = entry.answer.toLocaleLowerCase();
      const score = terms.reduce((total, term) => total +
        (title.includes(term) ? 5 : keywords.includes(term) ? 3 : body.includes(term) ? 1 : 0), 0);
      return { entry, score };
    }).filter(({ score }) => !terms.length || score > 0).sort((a, b) => b.score - a.score);
    status.textContent = matches.length ? `共 ${matches.length} 筆，點問題查看答案` : '找不到相符問題，試試更短的關鍵字。';
    results.replaceChildren(...matches.map(({ entry }) => {
      const card = document.createElement('details');
      const title = document.createElement('summary');
      title.textContent = (entry.urgency === 'urgent' ? '緊急就醫 · ' : '') + entry.question;
      if (entry.urgency === 'urgent') card.className = 'rb-knowledge-urgent';
      const answer = document.createElement('p');
      answer.textContent = entry.answer;
      const source = document.createElement('a');
      source.href = entry.source_url;
      source.target = '_blank';
      source.rel = 'noopener noreferrer';
      source.textContent = '查看資料來源';
      card.append(title, answer);
      if (source.protocol === 'https:') card.append(source);
      return card;
    }));
  }

  async function loadKnowledge() {
    if (knowledge || loadingKnowledge) return;
    loadingKnowledge = true;
    status.textContent = '正在載入知識庫…';
    try {
      const response = await fetch(new URL('./rabbit-knowledge.json', location.href));
      if (!response.ok) throw new Error('Knowledge unavailable');
      const data = await response.json();
      if (!Array.isArray(data.entries)) throw new Error('Invalid knowledge data');
      knowledge = data.entries;
      showKnowledge();
    } catch {
      status.textContent = '知識庫暫時無法載入。收起後重新開啟可再試。';
    } finally {
      loadingKnowledge = false;
    }
  }

  function activateAi() {
    void refreshQuota();
    if (!log.childElementCount) greet();
  }

  function switchView(ai) {
    $('#rbKnowledge').hidden = ai;
    $('#rbAiView').hidden = !ai;
    $('#rbKnowledgeTab').setAttribute('aria-pressed', String(!ai));
    $('#rbAiTab').setAttribute('aria-pressed', String(ai));
    if (ai) activateAi();
    else void loadKnowledge();
  }

  search.addEventListener('input', showKnowledge);
  $('#rbKnowledgeTab').addEventListener('click', () => switchView(false));
  $('#rbAiTab').addEventListener('click', () => switchView(true));

  const applyOverlayColor = $('#rbApplyOverlayColor');
  if (/Android|Windows/i.test(navigator.userAgent)) {
    applyOverlayColor.hidden = false;
    applyOverlayColor.href = 'lobit-rabbit://appearance/color?value=' + encodeURIComponent(color);
  }

  // ---------- 顏色 ----------
  function setColor(next) {
    color = next;
    store.set(next);
    if (!applyOverlayColor.hidden) {
      applyOverlayColor.href = 'lobit-rabbit://appearance/color?value=' + encodeURIComponent(next);
    }
    document.querySelectorAll('#rbFab .rb-bunny, #rbPanel .rb-head .rb-bunny, #rbLog .rb-bunny').forEach((el) => { el.dataset.color = next; });
    panel.querySelectorAll('.rb-swatch').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.color === next)));
  }
  $('#rbColorBtn').addEventListener('click', (e) => {
    const box = $('#rbColors'), open = box.hidden;
    box.hidden = !open;
    e.currentTarget.setAttribute('aria-expanded', String(open));
  });
  $('#rbColors').addEventListener('click', (e) => { const b = e.target.closest('.rb-swatch'); if (b) setColor(b.dataset.color); });

  // ---------- 開關 ----------
  function toggle(open = panel.hidden) {
    panel.hidden = !open;
    fab.classList.toggle('rb-open', open);
    fab.setAttribute('aria-expanded', String(open));
    fab.setAttribute('aria-label', open ? '關閉兔兔小幫手' : '開啟兔兔小幫手');
    if (open) {
      if ($('#rbAiView').hidden) void loadKnowledge();
      else activateAi();
    }
  }
  fab.addEventListener('click', () => toggle());
  $('#rbClose').addEventListener('click', () => toggle(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) toggle(false); });

  // ---------- 模式 ----------
  function setMode(next, quiet = false) {
    mode = next;
    panel.querySelectorAll('#rbAiView .rb-mode').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === next)));
    input.placeholder = MODES[next].hint;
    if (!quiet) addSuggestions();
  }
  panel.querySelector('#rbAiView .rb-modes').addEventListener('click', (e) => { const b = e.target.closest('.rb-mode'); if (b && b.dataset.mode !== mode) setMode(b.dataset.mode); });

  // ---------- 訊息 ----------
  function md(text) {
    // 先跳脫再做少量 Markdown：粗體、條列、段落
    const lines = esc(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').split('\n');
    let html = '', list = false;
    for (const raw of lines) {
      const line = raw.trim();
      const item = line.match(/^(?:[-*•]|\d+[.)])\s+(.*)/);
      if (item) { if (!list) { html += '<ul>'; list = true; } html += `<li>${item[1]}</li>`; continue; }
      if (list) { html += '</ul>'; list = false; }
      if (line) html += `<p>${line.replace(/^#{1,4}\s*/, '')}</p>`;
    }
    return html + (list ? '</ul>' : '');
  }
  function bubble(cls, html) {
    const el = document.createElement('div');
    el.className = 'rb-msg ' + cls;
    el.innerHTML = html;
    log.append(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }
  function addSuggestions() {
    log.querySelectorAll('.rb-suggest').forEach((el) => el.remove());
    const box = document.createElement('div');
    box.className = 'rb-suggest';
    box.innerHTML = MODES[mode].suggest.map((s) => `<button type="button">${esc(s)}</button>`).join('');
    box.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.textContent.startsWith('上傳')) file.click();
      else { input.value = b.textContent; input.focus(); }
    });
    log.append(box);
    log.scrollTop = log.scrollHeight;
  }
  function greet() {
    bubble('rb-bot', md('嗨！我是兔兔小幫手 🐇\n我可以：\n- 回答兔子飼養問題\n- 觀察兔子傷口照片，整理就診時可詢問的問題\n- 看兔子照片猜品種，介紹特色和飼養重點\n右上角的調色盤可以換我的顏色喔！'));
    addSuggestions();
  }

  // ---------- 照片 ----------
  async function shrink(f) {
    // 縮到長邊 1280px 的 JPEG，減少上傳量與費用
    const url = URL.createObjectURL(f);
    try {
      const img = await new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => fail(new Error('無法讀取這張圖片')); i.src = url; });
      const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const dataUrl = c.toDataURL('image/jpeg', 0.85);
      return { data: dataUrl.split(',')[1], media_type: 'image/jpeg', url: dataUrl };
    } finally { URL.revokeObjectURL(url); }
  }
  $('#rbAttach').addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const f = file.files[0]; file.value = '';
    if (!f) return;
    if (!f.type.startsWith('image/')) return bubble('rb-err', '請選擇圖片檔');
    try {
      pendingImage = await shrink(f);
      $('#rbPreview img').src = pendingImage.url;
      $('#rbPreview').hidden = false;
      input.focus();
    } catch (e) { bubble('rb-err', esc(e.message)); }
  });
  $('#rbClearImg').addEventListener('click', () => { pendingImage = null; $('#rbPreview').hidden = true; });

  // ---------- 送出 ----------
  input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 110) + 'px'; });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#rbForm').requestSubmit(); } });
  $('#rbForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const text = input.value.trim();
    if (!text && !pendingImage) return;
    if (!/兔|\brabbits?\b|\bbunn(?:y|ies)\b/i.test(text)) return bubble('rb-err', '請在問題中寫明兔子或兔寶；只接受與兔子相關的問題，照片也需要搭配文字說明。');
    if(remaining===0)return bubble('rb-err','此瀏覽器累計 3 次提問已用完。');
    log.querySelectorAll('.rb-suggest').forEach((el) => el.remove());
    const image = pendingImage;
    if (image && mode !== 'wound' && /傷|流血|受傷|破皮|結痂/.test(text)) setMode('wound', true);
    bubble('rb-user', (image ? `<img src="${image.url}" alt="上傳的照片">` : '') + esc(text || (mode === 'breed' ? '這是什麼品種？' : '請幫我看這個傷口')));
    history.push({ role: 'user', text: text || '', image: image ? { data: image.data, media_type: image.media_type } : null });
    input.value = ''; input.style.height = 'auto';
    pendingImage = null; $('#rbPreview').hidden = true;
    busy = true; $('#rbSend').disabled = true;
    const typing = bubble('rb-bot', '<span class="rb-typing"><i></i><i></i><i></i></span>');
    try {
      const data = await callBot({mode,text,image:image?{data:image.data,media_type:image.media_type}:null});
      updateQuota(data.remaining);
      typing.remove();
      bubble('rb-bot', md(data.reply));
      history.push({ role: 'assistant', text: data.reply });
    } catch (err) {
      typing.remove();
      history.pop();
      if(Number.isInteger(err.remaining))updateQuota(err.remaining);
      input.value=text;pendingImage=image;if(image){$('#rbPreview img').src=image.url;$('#rbPreview').hidden=false;}
      bubble('rb-err', '小幫手暫時沒辦法回答：' + esc(err.message));
    } finally { busy = false; $('#rbSend').disabled = remaining===0; }
  });

  let remaining=null,unlimited=false,liveReady=false; // liveReady：後端是否已支援即時檢查
  const DEVICE_KEY='lobit-bot-device-v1';
  function deviceToken(){
    let token=localStorage.getItem(DEVICE_KEY);
    if(!/^[0-9a-f]{64}$/.test(token||'')){
      token=Array.from(crypto.getRandomValues(new Uint8Array(32))).map(v=>v.toString(16).padStart(2,'0')).join('');
      localStorage.setItem(DEVICE_KEY,token);
      if(localStorage.getItem(DEVICE_KEY)!==token)throw new Error('請允許此瀏覽器儲存資料');
    }
    return token;
  }
  function updateQuota(value){
    if(!Number.isInteger(value)||value<0||value>3)return;
    remaining=value;
    $('#rbQuota').textContent=unlimited?'這台裝置不限 AI 次數':`此瀏覽器累計可問 3 次，目前剩餘 ${remaining} 次`;
    $('#rbSend').disabled=busy||remaining===0;
  }
  async function callBot(payload){
    const config=window.LOBIT_CONFIG||{};
    if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(config.url||''))throw new Error('AI 後端尚未設定');
    const response=await fetch(config.url+'/functions/v1/rabbit-bot',{
      method:'POST',headers:{'content-type':'application/json',...(config.publishableKey?{apikey:config.publishableKey}:{})},
      body:JSON.stringify({...payload,device_token:deviceToken()}),signal:AbortSignal.timeout(65000)
    });
    let data;try{data=await response.json();}catch{throw new Error('AI 後端未回傳有效資料');}
    if(!response.ok){const error=new Error(data.error||'AI 暫時無法連線');error.remaining=data.remaining;error.code=data.code;throw error;}
    return data;
  }
  async function refreshQuota(){
    try{const result=await callBot({action:'status'});liveReady=result.live===true;unlimited=result.unlimited===true;updateQuota(result.remaining);}
    catch{ $('#rbQuota').textContent='AI 尚未連線，剩餘次數待確認；請確認後端已恢復並更新。'; }
  }
  // 健康相機（health-camera.js）共用同一組裝置識別、剩餘次數與文字排版
  window.LobitBot={call:callBot,updateQuota,refreshQuota,md,remaining:()=>remaining,live:()=>liveReady,unlimited:()=>unlimited};
  // 網址加上 #device 時顯示裝置代碼，供站長加入不限次數名單。代碼是識別碼的雜湊，無法反推或冒用。
  async function showDeviceCode(){
    if(location.hash!=='#device'||document.getElementById('lobitDevice'))return;
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(deviceToken()));
    const code=Array.from(new Uint8Array(digest)).map(v=>v.toString(16).padStart(2,'0')).join('');
    const box=document.createElement('section');
    box.id='lobitDevice';box.className='panel';
    box.innerHTML='<h2>這台裝置的代碼</h2><p style="overflow-wrap:anywhere;font-family:monospace"></p><button type="button" class="primary">複製代碼</button>';
    box.querySelector('p').textContent=code;
    box.querySelector('button').addEventListener('click',async e=>{
      try{await navigator.clipboard.writeText(code);e.target.textContent='已複製';}
      catch{getSelection().selectAllChildren(box.querySelector('p'));e.target.textContent='請長按上方代碼複製';}
    });
    document.querySelector('#app header').after(box);
  }
  window.addEventListener('hashchange',()=>void showDeviceCode());
  void showDeviceCode();
  setMode('chat', true);
})();
