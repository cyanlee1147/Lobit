/* 兔寶健康相機。兩種用法：
 * 即時檢查：按下「開始即時檢查」後，約每 5 秒送一張畫面給 AI，最長 60 秒，最後整理總結。
 * 拍單張：畫面穩定時自動拍照，按下「開始 AI 檢視」後才送出。
 * 亮度、清晰度與晃動都在裝置上判斷；照片經由 rabbit-bot 後端送往 Gemini。 */
(() => {
  'use strict';
  const openBtn = document.getElementById('hcOpen');
  if (!openBtn) return;

  const PARTS = ['全身', '眼睛', '耳朵', '鼻子', '嘴巴牙齒', '皮膚傷口', '腳底', '屁股'];
  // 勾選任一項就直接提示就醫，不等 AI、也不會被 AI 的結果降級
  const LIVE_SECONDS = 60, LIVE_GAP = 5000;
  const PART_NAMES = { eyes: '眼睛', ears: '耳朵', nose: '鼻子', mouth: '嘴巴', coat: '皮毛', feet: '腳底', rear: '屁股', body: '整體姿勢' };
  const SIGN_NAMES = { discharge: '分泌物', redness: '泛紅', swelling: '腫脹', wound: '傷口', bleeding: '流血', hair_loss: '掉毛', crust: '結痂或皮屑', soiling: '髒污沾黏', asymmetry: '左右不對稱', posture: '姿勢異常', other: '異常' };
  // 心情只描述當下看起來的樣子；建議文字固定寫在這裡，不由 AI 臨時產生
  const MOODS = {
    relaxed: ['放鬆', '現在看起來很自在，讓牠好好休息就好。'],
    curious: ['好奇', '正在探索周圍，可以讓牠自己靠近聞一聞。'],
    alert: ['警覺', '可能聽到或看到什麼。先保持安靜，看牠會不會慢慢放鬆。'],
    scared: ['害怕', '先把鏡頭拿遠、降低音量，給牠可以躲的地方，不要硬抱。'],
    annoyed: ['不耐煩', '可能不想被打擾。先停止拍攝和觸摸，給牠一點空間。'],
    uncomfortable: ['可能不舒服', '弓背縮著、眼睛半閉有時和疼痛有關。請確認食慾和便便，不吃、不便便或沒精神時請立即聯絡獸醫。'],
  };
  const CUE_NAMES = { lying_stretched: '伸展側躺', loaf_loose: '鬆軟趴著', standing_up: '站起來觀察', ears_forward: '耳朵朝前', ears_back_loose: '耳朵自然向後', ears_flat_tense: '耳朵緊貼背部', eyes_half_closed: '眼睛半閉', eyes_wide: '眼睛睜大', crouched_tense: '壓低身體、緊繃', hunched: '弓背縮著', tail_raised: '尾巴抬起', exploring: '正在探索', eating_or_grooming: '吃東西或理毛' };
  const URGENT = ['不吃東西或沒有便便', '呼吸費力、張口呼吸', '癱軟、抽搐或反應很弱', '歪頭、站不穩', '流血止不住', '傷口有蛆或看得到骨頭', '腳不敢著地'];
  const LEVELS = {
    urgent: { label: '立即就醫', text: '請現在就聯絡看兔子的獸醫或急診。' },
    visit: { label: '建議看診', text: '看到需要獸醫確認的地方，請盡快預約。' },
    watch: { label: '持續觀察', text: '這張照片沒看到明顯異常，但不代表沒有生病。' },
    unclear: { label: '照片無法判斷', text: '換個光線或角度再拍一張。擔心的話請直接問獸醫。' },
    none: { label: '請看下方說明', text: '這次沒有明確的分級，請閱讀 AI 的說明。' },
  };

  const signChips = (name) => `<div class="hc-chips hc-warn">${URGENT.map((s) => `<label><input type="checkbox" name="${name}" value="${s}"><span>${s}</span></label>`).join('')}</div>`;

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
        <div class="segmented hc-mode" role="group" aria-label="檢查方式" hidden><button type="button" data-act="modeLive">即時檢查</button><button type="button" data-act="modePhoto">拍單張</button></div>
        <div class="hc-stage"><video playsinline muted autoplay></video><div class="hc-guide" aria-hidden="true"></div><p class="hc-time" hidden></p><p class="hc-found" role="alert" hidden></p><p class="hc-mood" role="status" hidden></p><p class="hc-hint" role="status"></p></div>
        <div class="hc-livebar" hidden>
          <ul class="hc-parts" aria-label="已看過的部位">${Object.entries(PART_NAMES).map(([k, v]) => `<li data-part="${k}">${v}</li>`).join('')}</ul>
          <button type="button" class="primary" data-act="toggleLive">開始即時檢查</button>
          <p class="muted small"><span class="hc-quota"></span>開始後約每 5 秒傳一張畫面給 Gemini，最長 60 秒，整次算 1 次。</p>
        </div>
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
      <section data-view="busy" class="hc-pad hc-busy" hidden><p role="status">兔兔正在整理這次檢查…</p></section>
      <section data-view="review" class="hc-pad" hidden>
        <img class="hc-photo" alt="剛拍的兔寶照片">
        <fieldset><legend>想看哪裡？</legend><div class="hc-chips">${PARTS.map((p, i) => `<label><input type="radio" name="hcPart" value="${p}"${i ? '' : ' checked'}><span>${p}</span></label>`).join('')}</div></fieldset>
        <fieldset><legend>兔寶現在有這些狀況嗎？（可複選）</legend>${signChips('hcSign')}</fieldset>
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
        <div class="hc-moodcard" hidden><b></b><span></span><small>只反映拍攝當下，鏡頭靠近也可能讓牠緊張。</small></div>
        <div class="hc-thumbs"></div>
        <div class="hc-reply"></div>
        <button type="button" class="secondary" data-act="resum" hidden>重新整理總結</button>
        <fieldset class="hc-livesigns"><legend>兔寶還有這些狀況嗎？鏡頭看不出來，請你確認</legend>${signChips('hcLiveSign')}</fieldset>
        <p class="muted small">AI 只看得到照片表面，可能漏看或看錯，不能當作診斷。兔子很會隱藏不舒服，食慾、便便或精神有變化時，請直接找獸醫。</p>
        <button type="button" class="danger" data-act="vet">找附近的兔科醫院</button>
        <div class="hc-save"><label class="hc-rabbit">存到哪隻兔寶<select></select></label><label class="hc-newname">兔寶名字<input type="text" maxlength="60"></label><button type="button" class="primary" data-act="save">存到醫療紀錄</button><p class="hc-saved small" role="status"></p></div>
        <button type="button" class="secondary" data-act="live">再檢查一次</button>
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
  let mode = null; // null：還在確認後端是否支援即時檢查
  let live = null; // 進行中的即時檢查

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
    photo = result = live = null;
    show('live');
    paintLive();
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
      else if (motion > (mode === 'live' ? 14 : 7)) message = '請拿穩，等兔寶停一下';
      steady = message ? 0 : steady + 1;
      // 開啟後先留 2.5 秒讓飼主對準
      const aiming = Date.now() - begun < 2500;
      if (aiming) steady = 0;
      if (mode === 'live') return liveTick(message);
      if (!mode) { steady = 0; hint.textContent = message || '把兔寶放進框內'; return; }
      hint.textContent = message || (aiming ? '把想檢查的部位放進框內' : '很好，保持不動…');
      if (steady >= 5) shoot();
    }, 300);
  }

  function toPhoto(source, width, height, limit = 1280) {
    const scale = Math.min(1, limit / Math.max(width, height));
    const c = document.createElement('canvas');
    c.width = Math.round(width * scale); c.height = Math.round(height * scale);
    c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', 0.85);
    return { url, data: url.split(',')[1], media_type: 'image/jpeg' };
  }
  function shoot() {
    if (!stream || !video.videoWidth || live) return;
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

  // ---------- 即時檢查 ----------
  function setMode(next) {
    if (live) return;
    mode = next;
    paintLive();
    if (stream) watchFrames();
  }
  async function detectMode() {
    const bot = window.LobitBot;
    // 後端尚未更新、連不上或太慢時，維持原本的拍單張
    const ready = bot ? await Promise.race([bot.refreshQuota().then(() => bot.live()), new Promise((ok) => setTimeout(ok, 5000, false))]) : false;
    $q('.hc-mode').hidden = !ready;
    if (!mode || !ready) setMode(ready && bot.remaining() !== 0 ? 'live' : 'photo');
    showQuota();
  }
  function paintLive() {
    const on = mode === 'live', left = window.LobitBot?.remaining();
    $q('[data-act="modeLive"]').classList.toggle('active', on);
    $q('[data-act="modePhoto"]').classList.toggle('active', mode === 'photo');
    $q('[data-act="modeLive"]').setAttribute('aria-pressed', String(on));
    $q('[data-act="modePhoto"]').setAttribute('aria-pressed', String(mode === 'photo'));
    root.querySelectorAll('.hc-mode button').forEach((b) => { b.disabled = !!live; });
    $q('.hc-livebar').hidden = !on;
    $q('.hc-controls').hidden = on;
    const btn = $q('[data-act="toggleLive"]');
    btn.textContent = live ? '結束並看總結' : left === 0 ? 'AI 次數已用完' : '開始即時檢查';
    btn.disabled = !live && left === 0;
    root.querySelectorAll('.hc-parts li').forEach((el) => el.classList.toggle('seen', !!live?.seen.has(el.dataset.part)));
    const found = live ? [...live.sightings.values()].filter((f) => f.confirmed) : [];
    $q('.hc-found').hidden = !found.length;
    $q('.hc-found').textContent = found.length ? '多次看到：' + found.map(describe).join('、') : '';
    // 即時畫面只看最近幾張，心情改變時才跟得上
    const mood = live && moodOf(live.moods.slice(-3));
    $q('.hc-mood').hidden = !mood;
    $q('.hc-mood').textContent = mood ? `看起來${MOODS[mood.name][0]}` : '';
    $q('.hc-time').hidden = !live;
  }
  // 至少兩張畫面一致，且占看得出心情的畫面一半以上才顯示；否則寧可說看不出來
  function moodOf(frames) {
    const tally = {};
    frames.forEach((f) => { tally[f.mood] = (tally[f.mood] || 0) + 1; });
    const [name, count] = Object.entries(tally).sort((a, b) => b[1] - a[1])[0] || [];
    if (!name || count < 2 || count * 2 <= frames.length) return null;
    const cues = {};
    frames.filter((f) => f.mood === name).forEach((f) => f.cues.forEach((c) => { cues[c] = (cues[c] || 0) + 1; }));
    return { name, cues: Object.entries(cues).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c]) => CUE_NAMES[c]) };
  }
  const describe = (f) => PART_NAMES[f.part] + SIGN_NAMES[f.sign];

  function toggleLive() {
    if (live) return void finishLive();
    if (!stream) return;
    live = { id: null, opened: Date.now(), began: 0, nextAt: 0, pending: null, closed: false, seen: new Set(), sightings: new Map(), shots: [], moods: [], moodSupported: false, errors: 0, message: '把兔寶放進框內' };
    paintLive();
  }
  function liveTick(problem) {
    const l = live;
    if (!l) { hint.textContent = problem || '準備好就按開始'; return; }
    const used = l.began ? (Date.now() - l.began) / 1000 : 0;
    $q('.hc-time').textContent = l.began ? `剩 ${Math.max(0, Math.ceil(LIVE_SECONDS - used))} 秒` : '尋找兔寶中';
    hint.textContent = problem || l.message;
    // 一直沒看到兔寶時也要停，避免鏡頭開著一直傳
    if (used >= LIVE_SECONDS || (!l.began && Date.now() - l.opened > 45000)) return void finishLive();
    if (!problem && !l.pending && Date.now() >= l.nextAt) l.pending = sendFrame(l).finally(() => { l.pending = null; });
  }
  async function sendFrame(l) {
    const shot = toPhoto(video, video.videoWidth, video.videoHeight, 1024);
    const image = { data: shot.data, media_type: shot.media_type };
    l.nextAt = Date.now() + LIVE_GAP;
    try {
      const out = await window.LobitBot.call(l.id ? { action: 'live_frame', session_id: l.id, image } : { action: 'live_start', image });
      if (l.closed) return;
      l.errors = 0;
      if (Number.isInteger(out.remaining)) window.LobitBot.updateQuota(out.remaining);
      if (out.session_id) { l.id = out.session_id; l.began = Date.now(); }
      readFrame(l, out, shot);
    } catch (e) {
      if (l.closed) return;
      if (Number.isInteger(e.remaining)) window.LobitBot.updateQuota(e.remaining);
      l.errors++;
      l.lastError = e.name === 'TypeError' ? '網路連不上' : e.name === 'TimeoutError' ? '等太久沒有回應' : e.message;
      l.message = 'AI 正在忙，鏡頭請繼續對著兔寶';
      l.nextAt = Date.now() + LIVE_GAP * 2;
      if (e.code === 'quota' || e.code === 'limit' || l.errors >= 3) setTimeout(() => { if (live === l) void finishLive(); }, 0);
    }
    if (live === l) paintLive();
  }
  // 同一部位的同一種異常，連續兩次看清楚那個部位時都出現，才算確認
  function readFrame(l, out, shot) {
    if (!out.rabbit) { l.message = '還沒看到兔寶，請對準牠'; return; }
    if (!out.clear) { l.message = '看不太清楚，靠近一點並拿穩'; return; }
    const findings = out.findings || [], parts = new Set([...(out.parts || []), ...findings.map((f) => f.part)]);
    parts.forEach((p) => l.seen.add(p));
    const keys = new Set(findings.map((f) => f.part + ':' + f.sign));
    l.sightings.forEach((f, key) => { if (!f.confirmed && parts.has(f.part) && !keys.has(key)) l.sightings.delete(key); });
    for (const key of keys) {
      const same = findings.filter((f) => f.part + ':' + f.sign === key);
      const f = l.sightings.get(key) || { ...same[0], count: 0, confirmed: false };
      f.count++;
      f.confirmed ||= f.count >= 2;
      f.concern = [f, ...same].some((x) => x.concern === 'urgent') ? 'urgent' : [f, ...same].some((x) => x.concern === 'vet') ? 'vet' : 'watch';
      f.shot = shot;
      l.sightings.set(key, f);
    }
    if (out.mood) l.moodSupported = true;
    if (MOODS[out.mood]) l.moods.push({ mood: out.mood, cues: (out.cues || []).filter((c) => CUE_NAMES[c]) });
    l.shots.push(shot);
    if (l.shots.length > 4) l.shots.splice(1, 1);
    const doubt = [...l.sightings.values()].find((f) => !f.confirmed);
    const next = Object.keys(PART_NAMES).find((p) => !l.seen.has(p));
    l.message = doubt ? `${PART_NAMES[doubt.part]}好像有${SIGN_NAMES[doubt.sign]}，再靠近讓我確認`
      : next === 'body' ? '退後一點，讓我看整隻兔寶' : next ? `接著讓我看${PART_NAMES[next]}` : '都看過了，可以按結束';
  }
  async function finishLive() {
    const l = live;
    if (!l || l.finishing) return;
    l.finishing = true;
    const mine = ++session;
    stopCamera();
    show('busy');
    await l.pending;
    if (mine !== session || l.closed) return;
    live = null;
    if (!l.id) {
      blocked(l.lastError ? `這次沒有完成：${l.lastError}` : '這次沒有清楚看到兔寶，不會扣次數。請到亮一點的地方再試一次。');
      return;
    }
    const confirmed = [...l.sightings.values()].filter((f) => f.confirmed);
    // 有確認異常的照片優先，其餘用最近看清楚的畫面補滿三張
    const shots = [...new Set([...confirmed.map((f) => f.shot), ...l.shots.slice().reverse()])].slice(0, 3);
    await summarize({ id: l.id, seen: [...l.seen], confirmed, shots, mood: moodOf(l.moods), moodSupported: l.moodSupported });
  }
  async function summarize(done) {
    const mine = session;
    show('busy');
    const worst = done.confirmed.some((f) => f.concern === 'urgent') ? 'urgent' : done.confirmed.some((f) => f.concern === 'vet') ? 'visit' : null;
    let level = 'none', reply, failed = false;
    try {
      const out = await window.LobitBot.call({ action: 'live_summary', session_id: done.id, parts: done.seen, findings: done.confirmed.map(({ part, sign, concern }) => ({ part, sign, concern })), images: done.shots.map(({ data, media_type }) => ({ data, media_type })) });
      level = LEVELS[out.level] ? out.level : 'none';
      reply = String(out.reply || '');
    } catch (e) {
      failed = true;
      reply = `AI 總結沒有完成（${e.name === 'TypeError' ? '網路連不上' : e.message}）。以下是檢查中記下的內容。`;
    }
    if (mine !== session) return;
    // 檢查中重複看到的異常，不會被總結降級
    if (worst === 'urgent' || (worst === 'visit' && level !== 'urgent')) level = worst;
    const unseen = Object.keys(PART_NAMES).filter((p) => !done.seen.includes(p)).map((p) => PART_NAMES[p]);
    reply += `\n\n**多次看到的異常**：${done.confirmed.length ? done.confirmed.map(describe).join('、') : '沒有'}`
      + `\n**看過的部位**：${done.seen.map((p) => PART_NAMES[p]).join('、') || '無'}` + (unseen.length ? `\n**沒看清楚**：${unseen.join('、')}` : '');
    photo = done.shots[0];
    result = { live: true, base: level, level, reply, part: '即時檢查', checked: [], note: '', photos: done.shots, done, failed, moodText: done.mood ? `${MOODS[done.mood.name][0]}${done.mood.cues.length ? `（${done.mood.cues.join('、')}）` : ''}` : done.moodSupported ? '看不出來' : '' };
    root.querySelectorAll('.hc-photo').forEach((el) => { el.src = photo.url; });
    root.querySelectorAll('[name="hcLiveSign"]').forEach((el) => { el.checked = false; });
    renderResult();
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
    const quotaText = window.LobitBot?.unlimited() ? '這台裝置不限 AI 次數。' : Number.isInteger(left) ? (left ? `AI 次數與兔兔小幫手共用，剩餘 ${left} 次。` : 'AI 次數已用完，狀況提示仍可使用。') : '';
    root.querySelectorAll('.hc-quota').forEach((el) => { el.textContent = quotaText; });
    paintLive();
    analyzeBtn.disabled = busy || left === 0;
    analyzeBtn.textContent = busy ? '兔兔正在看照片…' : left === 0 ? 'AI 次數已用完' : '開始 AI 檢視';
  }

  function question(part, checked, note) {
    return `請檢視這張兔子照片的外觀健康，不限於傷口。飼主想看的部位：${part}。`
      + (checked.length ? `飼主觀察到：${checked.join('、')}。` : '飼主沒有勾選緊急狀況。')
      + (note ? `飼主補充：${note}。` : '')
      + '第一行只寫「判定：」加上下列其中一個：立即就醫、建議看診、持續觀察、照片無法判斷。'
      + '接著依序簡短說明：看到什麼（眼耳鼻口、毛皮、皮膚、姿勢中照片可見的部分，看不到的請直說）、可能需要注意什麼、接下來怎麼做。'
      + '不要診斷病名或建議藥物。照片不是兔子或不清楚時，判定寫照片無法判斷。沒看到異常時，不要說兔子健康。'
      + '最後一行寫「心情：」，綜合姿勢、耳朵和眼睛描述當下看起來的狀態與看到的線索；沒拍到大部分身體或線索不足時寫「看不出來」。';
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
      result = { level, reply, part, checked, note, photos: [taken] };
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
  function paintLevel() {
    const info = LEVELS[result.level], box = $q('.hc-level');
    box.dataset.level = result.level;
    box.querySelector('b').textContent = info.label;
    box.querySelector('span').textContent = result.checked.length ? `你勾選了「${result.checked.join('、')}」，請現在就聯絡獸醫，不要只看 AI 的說明。` : info.text;
  }
  function renderResult() {
    const box = $q('.hc-level');
    paintLevel();
    $q('.hc-livesigns').hidden = !result.live;
    $q('[data-act="resum"]').hidden = !result.failed;
    const mood = result.done?.mood;
    $q('.hc-moodcard').hidden = !result.moodText;
    $q('.hc-moodcard').dataset.mood = mood?.name || '';
    $q('.hc-moodcard b').textContent = '心情：' + (mood ? MOODS[mood.name][0] : '看不出來');
    $q('.hc-moodcard span').textContent = mood ? (mood.cues.length ? `看到${mood.cues.join('、')}。` : '') + MOODS[mood.name][1] : '這次的線索不夠或互相矛盾。拍到整隻兔寶會比較好判斷。';
    $q('.hc-thumbs').replaceChildren(...result.photos.slice(1).map((p, i) => { const img = new Image(); img.src = p.url; img.alt = `檢查中的照片 ${i + 2}`; return img; }));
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
    const current = result, paths = [];
    let saved = false;
    if (!current) return;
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
      for (const shot of current.photos) {
        const target = `local-device/${crypto.randomUUID()}.jpg`;
        const bytes = Uint8Array.from(atob(shot.data), (c) => c.charCodeAt(0));
        await query(bucket.upload(target, new Blob([bytes], { type: 'image/jpeg' })));
        paths.push(target);
      }
      const now = new Date();
      const today = new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      const notes = [`部位：${current.part}`, current.checked.length ? `飼主觀察：${current.checked.join('、')}` : null, current.note ? `補充：${current.note}` : null, current.moodText ? `當下心情：${current.moodText}` : null, '', 'AI 說明（非獸醫診斷）：', current.reply.replace(/\*\*/g, '')].filter((v) => typeof v === 'string').join('\n');
      await query(db.from('medical_records').insert({ owner_id: 'local-device', rabbit_id: rabbitId, visited_at: today, clinic: null, reason: `AI ${current.live ? '即時檢查' : '相機檢視'}（非就診）：${LEVELS[current.level].label}`, notes: notes.slice(0, 9000), photos: paths }));
      saved = true;
      status.className = 'hc-saved small success';
      status.textContent = '已存到「醫療」分頁，只保存在這台裝置。';
      if (typeof refreshAll === 'function') await refreshAll().catch(() => {});
    } catch (e) {
      if (!saved && paths.length) await bucket.remove(paths);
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
    mode = null;
    void startCamera();
    void detectMode();
  }
  function resetForm() {
    root.querySelectorAll('[name="hcSign"]').forEach((el) => { el.checked = false; });
    $q('[name="hcPart"]').checked = true;
    $q('.hc-note').value = '';
    $q('.hc-alert').hidden = true;
  }
  function close() {
    session++;
    if (live) live.closed = true;
    live = null;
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
    toggleLive, modeLive: () => setMode('live'), modePhoto: () => setMode('photo'),
    resum: () => { if (result?.done) void summarize(result.done); },
    close, shoot, analyze, save, vet: findVet, live: startCamera,
    pick: () => $q('.hc-file').click(),
    native: () => $q('.hc-native').click(),
    flip: () => { if (live) return; facing = facing === 'user' ? 'environment' : 'user'; void startCamera(); },
  };
  openBtn.addEventListener('click', open);
  root.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) void actions[b.dataset.act](); });
  root.addEventListener('change', (e) => {
    if (e.target.type === 'file') void pickFile(e.target);
    else if (e.target.name === 'hcSign') $q('.hc-alert').hidden = !signs().length;
    else if (e.target.name === 'hcLiveSign' && result?.live) {
      result.checked = [...root.querySelectorAll('[name="hcLiveSign"]:checked')].map((el) => el.value);
      result.level = result.checked.length ? 'urgent' : result.base;
      paintLevel();
    }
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
    if (document.hidden && live) void finishLive();
    else if (document.hidden) { session++; stopCamera(); } else void startCamera();
  });
  window.addEventListener('pagehide', stopCamera);
})();
