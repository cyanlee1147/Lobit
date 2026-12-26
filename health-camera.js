/* 兔寶健康相機：在裝置上開相機、判斷畫面是否夠亮夠清楚並自動拍照；
 * 只有按下「開始 AI 檢視」後，照片才會經由 rabbit-bot 後端送往 Gemini。 */
(() => {
  'use strict';
  const openBtn = document.getElementById('hcOpen');
  if (!openBtn) return;

  const PARTS = ['全身', '眼睛', '耳朵', '鼻子', '嘴巴牙齒', '皮膚傷口', '腳底', '屁股'];
  // 勾選任一項就直接提示就醫，不等 AI、也不會被 AI 的結果降級
  const URGENT = ['不吃東西或沒有便便', '呼吸費力、張口呼吸', '癱軟、抽搐或反應很弱', '歪頭、站不穩', '流血止不住', '傷口有蛆或看得到骨頭', '腳不敢著地'];
  const LEVELS = {
    urgent: { label: '立即就醫', text: '請現在就聯絡看兔子的獸醫或急診。' },
    visit: { label: '建議看診', text: '看到需要獸醫確認的地方，請盡快預約。' },
    watch: { label: '持續觀察', text: '這張照片沒看到明顯異常，但不代表沒有生病。' },
    unclear: { label: '照片無法判斷', text: '換個光線或角度再拍一張。擔心的話請直接問獸醫。' },
    none: { label: '請看下方說明', text: '這次沒有明確的分級，請閱讀 AI 的說明。' },
  };

  const root = document.createElement('div');
  root.id = 'hcRoot';
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', '兔寶健康相機');
  root.innerHTML = `
    <div class="hc-box">
      <div class="hc-head"><b>兔寶健康相機</b><button type="button" class="hc-close" data-act="close" aria-label="關閉相機">✕</button></div>
      <section data-view="live">
        <div class="hc-stage"><video playsinline muted autoplay></video><div class="hc-guide" aria-hidden="true"></div><p class="hc-hint" role="status"></p></div>
        <div class="hc-controls">
          <button type="button" class="hc-side" data-act="pick">相簿</button>
          <button type="button" class="hc-shutter" data-act="shoot" aria-label="拍照"></button>
          <button type="button" class="hc-side" data-act="flip">切換鏡頭</button>
        </div>
      </section>
      <section data-view="blocked" class="hc-pad" hidden>
        <p class="hc-blocked"></p>
        <button type="button" class="primary" data-act="native">改用手機相機拍照</button>
        <button type="button" class="secondary" data-act="pick">從相簿選照片</button>
        <button type="button" class="secondary" data-act="live">再試一次</button>
      </section>
      <section data-view="review" class="hc-pad" hidden>
        <img class="hc-photo" alt="剛拍的兔寶照片">
        <fieldset><legend>想看哪裡？</legend><div class="hc-chips">${PARTS.map((p, i) => `<label><input type="radio" name="hcPart" value="${p}"${i ? '' : ' checked'}><span>${p}</span></label>`).join('')}</div></fieldset>
        <fieldset><legend>兔寶現在有這些狀況嗎？（可複選）</legend><div class="hc-chips hc-warn">${URGENT.map((s) => `<label><input type="checkbox" name="hcSign" value="${s}"><span>${s}</span></label>`).join('')}</div></fieldset>
        <p class="hc-alert" role="alert" hidden>有這種狀況請<b>立即就醫</b>，不用等 AI 檢視。<button type="button" class="danger" data-act="vet">找附近的兔科醫院</button></p>
        <label>補充說明（選填）<textarea class="hc-note" maxlength="300" placeholder="例如：左眼昨天開始流眼淚"></textarea></label>
        <p class="hc-error error" role="alert" hidden></p>
        <button type="button" class="primary" data-act="analyze">開始 AI 檢視</button>
        <button type="button" class="secondary" data-act="live">重拍</button>
        <p class="muted small"><span class="hc-quota"></span>按下後，照片與說明會傳送至 Gemini 分析。</p>
      </section>
      <section data-view="result" class="hc-pad" hidden>
        <div class="hc-level" role="status" tabindex="-1"><b></b><span></span></div>
        <img class="hc-photo" alt="這次檢視的兔寶照片">
        <div class="hc-reply"></div>
        <p class="muted small">AI 只看得到照片表面，可能漏看或看錯，不能當作診斷。兔子很會隱藏不舒服，食慾、便便或精神有變化時，請直接找獸醫。</p>
        <button type="button" class="danger" data-act="vet">找附近的兔科醫院</button>
        <div class="hc-save"><label class="hc-rabbit">存到哪隻兔寶<select></select></label><label class="hc-newname">兔寶名字<input type="text" maxlength="60"></label><button type="button" class="primary" data-act="save">存到醫療紀錄</button><p class="hc-saved small" role="status"></p></div>
        <button type="button" class="secondary" data-act="live">再拍一張</button>
      </section>
    </div>
    <input type="file" class="hc-file" accept="image/*" hidden>
    <input type="file" class="hc-native" accept="image/*" capture="environment" hidden>`;
  document.body.append(root);

  const $q = (s) => root.querySelector(s);
  const video = $q('video'), hint = $q('.hc-hint'), analyzeBtn = $q('[data-act="analyze"]'), saveBtn = $q('[data-act="save"]');
  const probe = document.createElement('canvas');
  probe.width = 64; probe.height = 48;
  const probeCtx = probe.getContext('2d', { willReadFrequently: true });
  let stream = null, session = 0, timer = 0, facing = 'environment', photo = null, result = null;

  function show(view) {
    root.querySelectorAll('[data-view]').forEach((el) => { el.hidden = el.dataset.view !== view; });
    $q('.hc-box').scrollTop = 0;
  }
  function stopCamera() {
    clearInterval(timer);
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    video.srcObject = null;
  }

  // ---------- 相機 ----------
  async function startCamera() {
    const mine = ++session;
    stopCamera();
    photo = result = null;
    show('live');
    hint.textContent = '正在開啟相機…';
    if (!navigator.mediaDevices?.getUserMedia) return blocked('這個瀏覽器不支援直接開啟相機。');
    try {
      const next = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 960 } } });
      // 等待授權時若已關閉或重開，立刻釋放這個鏡頭
      if (mine !== session) { next.getTracks().forEach((t) => t.stop()); return; }
      stream = next;
      video.srcObject = next;
      video.classList.toggle('hc-mirror', facing === 'user');
      await video.play();
      if (mine === session) watchFrames();
    } catch (e) {
      if (mine !== session) return;
      blocked(e.name === 'NotAllowedError' ? '相機權限沒有開啟。請在瀏覽器的網站設定允許相機，或用下面的方式拍照。'
        : e.name === 'NotFoundError' ? '這個裝置找不到相機。' : '相機暫時打不開，可能正被其他 App 使用。');
    }
  }
  function blocked(message) {
    stopCamera();
    $q('.hc-blocked').textContent = message;
    show('blocked');
  }

  // 在裝置上檢查亮度、清晰度和晃動；連續穩定約 1.5 秒就自動拍照
  function watchFrames() {
    let last = null, steady = 0;
    const begun = Date.now();
    clearInterval(timer);
    timer = setInterval(() => {
      if (video.readyState < 2) return;
      probeCtx.drawImage(video, 0, 0, 64, 48);
      const px = probeCtx.getImageData(0, 0, 64, 48).data;
      const gray = new Float32Array(64 * 48);
      let sum = 0, edge = 0, move = 0;
      for (let i = 0; i < gray.length; i++) {
        gray[i] = px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11;
        sum += gray[i];
        if (i % 64) edge += Math.abs(gray[i] - gray[i - 1]);
        if (last) move += Math.abs(gray[i] - last[i]);
      }
      const light = sum / gray.length, detail = edge / gray.length, motion = last ? move / gray.length : 99;
      last = gray;
      let message = '';
      if (light < 45) message = '太暗了，請到亮一點的地方';
      else if (light > 225) message = '太亮了，請避開直射光';
      else if (detail < 1.2) message = '看不清楚，請對準兔寶並靠近一點';
      else if (motion > 7) message = '請拿穩，等兔寶停一下';
      steady = message ? 0 : steady + 1;
      // 開啟後先留 2.5 秒讓飼主對準
      const aiming = Date.now() - begun < 2500;
      if (aiming) steady = 0;
      hint.textContent = message || (aiming ? '把想檢查的部位放進框內' : '很好，保持不動…');
      if (steady >= 5) shoot();
    }, 300);
  }

  function toPhoto(source, width, height) {
    const scale = Math.min(1, 1280 / Math.max(width, height));
    const c = document.createElement('canvas');
    c.width = Math.round(width * scale); c.height = Math.round(height * scale);
    c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', 0.85);
    return { url, data: url.split(',')[1], media_type: 'image/jpeg' };
  }
  function shoot() {
    if (!stream || !video.videoWidth) return;
    const taken = toPhoto(video, video.videoWidth, video.videoHeight);
    session++;
    stopCamera();
    review(taken);
  }
  async function pickFile(input) {
    const f = input.files[0];
    input.value = '';
    if (!f) return;
    const mine = ++session;
    stopCamera();
    const url = URL.createObjectURL(f);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      if (mine === session) review(toPhoto(img, img.naturalWidth, img.naturalHeight));
    } catch {
      if (mine === session) blocked('無法讀取這張圖片，請換一張。');
    } finally { URL.revokeObjectURL(url); }
  }

  // ---------- 確認照片 ----------
  const signs = () => [...root.querySelectorAll('[name="hcSign"]:checked')].map((el) => el.value);
  function review(taken) {
    photo = taken;
    result = null;
    root.querySelectorAll('.hc-photo').forEach((el) => { el.src = taken.url; });
    $q('.hc-error').hidden = true;
    show('review');
    showQuota();
    window.LobitBot?.refreshQuota().then(showQuota);
  }
  function showQuota() {
    const left = window.LobitBot?.remaining();
    const busy = analyzeBtn.dataset.busy === '1';
    $q('.hc-quota').textContent = Number.isInteger(left) ? (left ? `AI 次數與兔兔小幫手共用，剩餘 ${left} 次。` : 'AI 次數已用完，上面的狀況提示仍可使用。') : '';
    analyzeBtn.disabled = busy || left === 0;
    analyzeBtn.textContent = busy ? '兔兔正在看照片…' : '開始 AI 檢視';
  }

  function question(part, checked, note) {
    return `請檢視這張兔子照片的外觀健康，不限於傷口。飼主想看的部位：${part}。`
      + (checked.length ? `飼主觀察到：${checked.join('、')}。` : '飼主沒有勾選緊急狀況。')
      + (note ? `飼主補充：${note}。` : '')
      + '第一行只寫「判定：」加上下列其中一個：立即就醫、建議看診、持續觀察、照片無法判斷。'
      + '接著依序簡短說明：看到什麼（眼耳鼻口、毛皮、皮膚、姿勢中照片可見的部分，看不到的請直說）、可能需要注意什麼、接下來怎麼做。'
      + '不要診斷病名或建議藥物。照片不是兔子或不清楚時，判定寫照片無法判斷。沒看到異常時，不要說兔子健康。';
  }
  function levelOf(reply) {
    const found = reply.match(/(?:判定|嚴重程度)[*＊\s]*[:：][*＊\s「]*(需?立即就醫|建議看診|持續觀察|照片無法判斷)/)?.[1];
    if (!found) return 'none';
    return found.includes('立即') ? 'urgent' : { 建議看診: 'visit', 持續觀察: 'watch', 照片無法判斷: 'unclear' }[found];
  }
  async function analyze() {
    if (!photo || analyzeBtn.dataset.busy === '1') return;
    const mine = session, taken = photo, checked = signs();
    const part = $q('[name="hcPart"]:checked').value, note = $q('.hc-note').value.trim();
    const error = $q('.hc-error');
    error.hidden = true;
    analyzeBtn.dataset.busy = '1';
    showQuota();
    try {
      if (!window.LobitBot) throw new Error('小幫手尚未載入，請重新整理頁面');
      const data = await window.LobitBot.call({ mode: 'wound', text: question(part, checked, note), image: { data: taken.data, media_type: taken.media_type } });
      window.LobitBot.updateQuota(data.remaining);
      if (mine !== session) return;
      const reply = String(data.reply || '').trim();
      if (!reply) throw new Error('AI 沒有回傳內容，請再試一次');
      const level = checked.length ? 'urgent' : levelOf(reply);
      result = { level, reply, part, checked, note };
      renderResult();
    } catch (e) {
      if (Number.isInteger(e.remaining)) window.LobitBot?.updateQuota(e.remaining);
      if (mine !== session) return;
      error.textContent = '這次沒有完成檢視：' + (e.name === 'TimeoutError' ? '等太久沒有回應' : e.name === 'TypeError' ? '網路連不上' : e.message);
      error.hidden = false;
    } finally {
      analyzeBtn.dataset.busy = '';
      showQuota();
    }
  }

  // ---------- 結果 ----------
  function renderResult() {
    const info = LEVELS[result.level], box = $q('.hc-level');
    box.dataset.level = result.level;
    box.querySelector('b').textContent = info.label;
    box.querySelector('span').textContent = result.checked.length ? `你勾選了「${result.checked.join('、')}」，請現在就聯絡獸醫，不要只看 AI 的說明。` : info.text;
    $q('.hc-reply').innerHTML = window.LobitBot.md(result.reply); // md 會先跳脫 HTML
    $q('.hc-saved').textContent = '';
    saveBtn.disabled = false;
    show('result');
    box.focus();
    void loadRabbits();
  }
  async function query(q) { const r = await q; if (r.error) throw r.error; return r.data; }
  async function loadRabbits() {
    let rows = [];
    try { rows = await query(window.LobitLocal.from('rabbits').select('*').order('created_at', { ascending: true })); } catch { /* 儲存時會再顯示錯誤 */ }
    $q('.hc-rabbit select').replaceChildren(...rows.map((r) => new Option(r.name, r.id)));
    $q('.hc-rabbit').hidden = !rows.length;
    $q('.hc-newname').hidden = rows.length > 0;
  }
  async function save() {
    const status = $q('.hc-saved'), db = window.LobitLocal, bucket = db.storage.from('medical-photos');
    const current = result, taken = photo;
    let path = null;
    if (!current || !taken) return;
    saveBtn.disabled = true;
    try {
      let rabbitId = $q('.hc-rabbit select').value;
      if (!rabbitId) {
        const name = $q('.hc-newname input').value.trim();
        if (!name) throw new Error('請先填寫兔寶名字');
        const rows = await query(db.from('rabbits').insert({ owner_id: 'local-device', name, breed: null }));
        rabbitId = rows[rows.length - 1].id;
        await loadRabbits();
        $q('.hc-rabbit select').value = rabbitId;
      }
      const target = `local-device/${crypto.randomUUID()}.jpg`;
      const bytes = Uint8Array.from(atob(taken.data), (c) => c.charCodeAt(0));
      await query(bucket.upload(target, new Blob([bytes], { type: 'image/jpeg' })));
      path = target;
      const now = new Date();
      const today = new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      const notes = [`部位：${current.part}`, current.checked.length ? `飼主觀察：${current.checked.join('、')}` : null, current.note ? `補充：${current.note}` : null, '', 'AI 說明（非獸醫診斷）：', current.reply.replace(/\*\*/g, '')].filter((v) => typeof v === 'string').join('\n');
      await query(db.from('medical_records').insert({ owner_id: 'local-device', rabbit_id: rabbitId, visited_at: today, clinic: null, reason: `AI 相機檢視（非就診）：${LEVELS[current.level].label}`, notes: notes.slice(0, 9000), photos: [path] }));
      path = null;
      status.className = 'hc-saved small success';
      status.textContent = '已存到「醫療」分頁，只保存在這台裝置。';
      if (typeof refreshAll === 'function') await refreshAll().catch(() => {});
    } catch (e) {
      if (path) await bucket.remove([path]);
      status.className = 'hc-saved small error';
      status.textContent = '沒有存成功：' + e.message;
      saveBtn.disabled = false;
    }
  }

  // ---------- 開關 ----------
  function open() {
    root.hidden = false;
    document.body.style.overflow = 'hidden';
    resetForm();
    $q('.hc-close').focus();
    void startCamera();
  }
  function resetForm() {
    root.querySelectorAll('[name="hcSign"]').forEach((el) => { el.checked = false; });
    $q('[name="hcPart"]').checked = true;
    $q('.hc-note').value = '';
    $q('.hc-alert').hidden = true;
  }
  function close() {
    session++;
    stopCamera();
    photo = result = null;
    root.hidden = true;
    document.body.style.overflow = '';
    openBtn.focus();
  }
  function findVet() {
    close();
    document.querySelector('[data-page="medical"]')?.click();
    const vet = document.getElementById('nearbyVet');
    vet?.scrollIntoView({ block: 'center' });
    vet?.click();
  }
  const actions = {
    close, shoot, analyze, save, vet: findVet, live: startCamera,
    pick: () => $q('.hc-file').click(),
    native: () => $q('.hc-native').click(),
    flip: () => { facing = facing === 'user' ? 'environment' : 'user'; void startCamera(); },
  };
  openBtn.addEventListener('click', open);
  root.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) void actions[b.dataset.act](); });
  root.addEventListener('change', (e) => {
    if (e.target.type === 'file') void pickFile(e.target);
    else if (e.target.name === 'hcSign') $q('.hc-alert').hidden = !signs().length;
  });
  // 掛在 document：切換畫面後焦點可能離開對話框
  document.addEventListener('keydown', (e) => {
    if (root.hidden) return;
    if (e.key === 'Escape') { e.stopPropagation(); return close(); }
    if (e.key !== 'Tab') return;
    const items = [...root.querySelectorAll('button,select,textarea,input:not([type=file])')].filter((el) => !el.disabled && el.offsetParent);
    const edge = e.shiftKey ? items[0] : items[items.length - 1];
    if (document.activeElement === edge || !root.contains(document.activeElement)) { e.preventDefault(); (e.shiftKey ? items[items.length - 1] : items[0]).focus(); }
  });
  // 切到背景時關掉鏡頭，回來再重新開啟
  document.addEventListener('visibilitychange', () => {
    if (root.hidden || $q('[data-view="live"]').hidden) return;
    if (document.hidden) { session++; stopCamera(); } else void startCamera();
  });
  window.addEventListener('pagehide', stopCamera);
})();
