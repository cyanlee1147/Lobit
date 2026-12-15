(() => {
  const panel = document.getElementById('rbPanel');
  const launcher = document.getElementById('rbFab');
  const header = panel?.querySelector('.rb-head');
  const close = panel?.querySelector('#rbClose');
  if (!header || !launcher || !close || header.querySelector('.rb-mini-grip')) return;

  const bounds = window.visualViewport;
  const gap = 10;
  let position;
  let drag;
  let frame;
  const grip = document.createElement('button');
  grip.type = 'button';
  grip.className = 'rb-mini-grip';
  grip.textContent = '⠿';
  grip.setAttribute('aria-label', '移動小幫手。用方向鍵移動，按 Home 回到預設位置');
  header.prepend(grip);
  panel.classList.add('rb-mini');

  function fit() {
    const left = bounds?.offsetLeft ?? 0;
    const top = bounds?.offsetTop ?? 0;
    const width = bounds?.width ?? document.documentElement.clientWidth;
    const height = bounds?.height ?? document.documentElement.clientHeight;
    const launcherWidth = launcher.offsetWidth;
    const launcherHeight = launcher.offsetHeight;
    const overlap = 8;
    if (panel.hidden) {
      if (launcher.style.left) {
        const x = parseFloat(launcher.style.left);
        const y = parseFloat(launcher.style.top);
        launcher.style.left = Math.max(left + gap, Math.min(left + width - gap - launcherWidth, x)) + 'px';
        launcher.style.top = Math.max(top + gap, Math.min(top + height - gap - launcherHeight, y)) + 'px';
      }
      return;
    }
    panel.style.setProperty('--rb-mini-space-x', Math.max(0, width - gap * 2) + 'px');
    const keyboard = bounds && document.documentElement.clientHeight - bounds.height > 120 && bounds.scale === 1;
    const reserved = launcherHeight - overlap + (keyboard ? 0 : Math.min(20, height * 0.04));
    panel.style.setProperty('--rb-mini-space-y', Math.max(0, height - gap * 2 - reserved) + 'px');
    const panelWidth = panel.offsetWidth;
    const panelHeight = panel.offsetHeight;
    const bottom = top + height - gap - reserved;
    const point = position ?? {x: left + width - gap - panelWidth, y: bottom - panelHeight};
    const x = Math.max(left + gap, Math.min(left + width - gap - panelWidth, point.x));
    const y = Math.max(top + gap, Math.min(bottom - panelHeight, point.y));
    panel.style.left = x + 'px';
    panel.style.top = y + 'px';
    if (!launcher.classList.contains('rb-attached')) launcher.classList.add('rb-attached');
    launcher.style.left = Math.max(left + gap, x + panelWidth - launcherWidth) + 'px';
    launcher.style.top = (y + panelHeight - overlap) + 'px';
  }

  function enableResize(side) {
    const handle = document.createElement('div');
    handle.className = 'rb-resize rb-resize-' + side;
    handle.setAttribute('aria-hidden', 'true');
    panel.append(handle);
    let start;
    handle.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      start = { id: event.pointerId, x: event.clientX, y: event.clientY, box: panel.getBoundingClientRect() };
      handle.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    handle.addEventListener('pointermove', event => {
      if (start?.id !== event.pointerId) return;
      const { box } = start;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      const viewportLeft = (bounds?.offsetLeft ?? 0) + gap;
      const viewportTop = (bounds?.offsetTop ?? 0) + gap;
      const viewportRight = viewportLeft + (bounds?.width ?? document.documentElement.clientWidth) - gap * 2;
      const viewportBottom = viewportTop + parseFloat(panel.style.getPropertyValue('--rb-mini-space-y'));
      const minWidth = Math.min(270, box.width);
      const minHeight = Math.min(265, box.height);
      let { left, right, top, bottom } = box;
      if (side.includes('left')) left = Math.max(viewportLeft, Math.min(right - minWidth, left + dx));
      if (side.includes('right')) right = Math.min(viewportRight, Math.max(left + minWidth, right + dx));
      if (side.includes('top')) top = Math.max(viewportTop, Math.min(bottom - minHeight, top + dy));
      if (side.includes('bottom')) bottom = Math.min(viewportBottom, Math.max(top + minHeight, bottom + dy));
      position = { x: left, y: top };
      panel.style.setProperty('--rb-user-width', (right - left) + 'px');
      panel.style.setProperty('--rb-user-height', (bottom - top) + 'px');
      fit();
    });
    handle.addEventListener('lostpointercapture', () => { start = undefined; });
  }

  for (const side of ['left', 'right', 'top', 'bottom', 'top-left', 'top-right', 'bottom-left', 'bottom-right']) enableResize(side);

  function scheduleFit() {
    if (frame !== undefined) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      fit();
    });
  }

  function moveFrom(box, dx, dy) {
    position = {x: box.left + dx, y: box.top + dy};
    fit();
    const visible = panel.getBoundingClientRect();
    position = {x: visible.left, y: visible.top};
  }

  header.addEventListener('pointerdown', event => {
    const button = event.target.closest('button');
    if (drag || !event.isPrimary || event.button !== 0 || (button && button !== grip)) return;
    drag = {id: event.pointerId, x: event.clientX, y: event.clientY, box: panel.getBoundingClientRect()};
    header.setPointerCapture(event.pointerId);
  });
  header.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const x = event.clientX - drag.x;
    const y = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(x, y) < 4) return;
    drag.moved = true;
    moveFrom(drag.box, x, y);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    header.addEventListener(type, event => {
      if (drag?.id === event.pointerId) drag = undefined;
    });
  }

  grip.addEventListener('keydown', event => {
    const step = event.shiftKey ? 40 : 12;
    const offset = {ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step]}[event.key];
    if (event.key !== 'Home' && !offset) return;
    event.preventDefault();
    if (offset) moveFrom(panel.getBoundingClientRect(), ...offset);
    else {
      position = undefined;
      panel.style.removeProperty('--rb-user-width');
      panel.style.removeProperty('--rb-user-height');
      fit();
    }
  });

  function placeFocus() {
    if (panel.contains(document.activeElement) || document.activeElement === document.body) {
      launcher.focus({preventScroll: true});
    }
  }
  close.setAttribute('aria-label', '收合兔兔小幫手');
  close.addEventListener('click', placeFocus);
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.defaultPrevented) close.click();
  });

  const monitor = new MutationObserver(scheduleFit);
  monitor.observe(launcher, {attributes: true, attributeFilter: ['aria-expanded', 'class']});
  monitor.observe(panel, {attributes: true, attributeFilter: ['class', 'hidden']});
  new ResizeObserver(scheduleFit).observe(panel);
  window.addEventListener('resize', scheduleFit);
  bounds?.addEventListener('resize', scheduleFit);
  bounds?.addEventListener('scroll', scheduleFit);
  fit();
})();
