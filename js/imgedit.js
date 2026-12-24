// Image editor for banners and backgrounds: crop to a frame by dragging and zooming, rotate,
// fine-tune brightness / contrast / saturation / blur, and preview on a laptop and phone shape.
import { esc, openSheet, closeSheet, toast, $, $$, icon } from './ui.js';

const PRESETS = {
  // Shapes measured from the real Calendar banner: about 10:1 on a laptop, about 2.4:1 on a phone.
  banner: { title: 'Laptop banner', aspects: [['Laptop', 10], ['Wider', 12], ['Taller', 7]], def: 10, outW: 2000 },
  bannerPhone: { title: 'Phone banner', aspects: [['Phone', 2.4], ['Wider', 2.8], ['Taller', 2]], def: 2.4, outW: 1000 },
  bg: { title: 'Laptop background', aspects: [['16:10', 1.6], ['16:9', 16 / 9], ['3:2', 1.5]], def: 1.6, outW: 1920 },
  bgPhone: { title: 'Phone background', aspects: [['Phone', 9 / 19.5], ['Tall', 9 / 16]], def: 9 / 19.5, outW: 1000 },
};

function loadImage(src) {
  return new Promise((res, rej) => { const img = new Image(); img.onload = () => res(img); img.onerror = () => rej(new Error('That image could not be opened.')); img.src = src; });
}
// Downscale very large photos first so editing stays smooth.
async function normalise(fileOrUrl) {
  const src = typeof fileOrUrl === 'string' ? fileOrUrl : URL.createObjectURL(fileOrUrl);
  const img = await loadImage(src);
  const max = 2600, k = Math.min(1, max / Math.max(img.width, img.height));
  if (k === 1 && typeof fileOrUrl === 'string') return img;
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  if (typeof fileOrUrl !== 'string') URL.revokeObjectURL(src);
  return loadImage(c.toDataURL('image/jpeg', 0.9));
}

// Resolves to { image: dataURL, shade?: number, source: dataURL, params } or null if cancelled.
export async function editImage({ kind, file, source, params, shade = 0.35 }) {
  const P = PRESETS[kind], isBanner = kind === 'banner' || kind === 'bannerPhone';
  let img;
  try { img = await normalise(file || source); } catch (e) { toast(e.message); return null; }
  const st = { aspect: P.def, zoom: 1, ox: 0, oy: 0, rot: 0, bright: 100, contrast: 100, sat: 100, blur: 0, shade, ...(params || {}) };
  // An older crop made for another shape starts from this slot's own shape instead.
  if (!P.aspects.some(([, a]) => Math.abs(a - st.aspect) < 0.01)) st.aspect = P.def;
  const originalSrc = img.src;

  return new Promise(resolve => {
    let done = false;
    const slider = (k, label, min, max, step = 1, unit = '%') => `<label class="slider"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${st[k]}" data-k="${k}"><output data-o="${k}">${st[k]}${unit}</output></label>`;
    const el = openSheet({
      title: `Adjust ${P.title.toLowerCase()}`, wide: 'x',
      body: `<div class="imged">
        <div class="imged-main"><div class="imged-stage" style="--ar:${st.aspect}"><canvas></canvas><div class="imged-grid" aria-hidden="true"></div></div>
          <p class="hint" style="text-align:center">Drag to move · scroll or pinch to zoom</p>
          <div class="row wrap" style="justify-content:center">${P.aspects.length > 1 ? `<div class="seg sm" role="group" aria-label="Shape">${P.aspects.map(([l, a]) => `<button type="button" data-aspect="${a}" aria-pressed="${Math.abs(a - st.aspect) < 0.01}">${l}</button>`).join('')}</div>` : ''}
          <button type="button" class="btn sm" data-rot>${icon('repeat')} Rotate</button><button type="button" class="btn sm ghost" data-reset>Reset</button></div></div>
        <div class="imged-side">
          ${slider('zoom', 'Zoom', 1, 4, 0.01, '×')}
          ${slider('bright', 'Brightness', 50, 150)}${slider('contrast', 'Contrast', 50, 150)}${slider('sat', 'Saturation', 0, 200)}
          ${!isBanner ? slider('blur', 'Blur', 0, 12, 0.5, 'px') : slider('shade', 'Text shade', 0, 0.8, 0.05, '')}
          <h3 style="margin:14px 0 8px">Preview</h3>
          <div class="imged-previews">${kind === 'banner'
            ? `<div><div class="pv pv-banner-wide"><b>November 2026</b><span>Income $1,506.92 · Spent $324.88</span></div><span class="tiny muted">Laptop</span></div>`
            : kind === 'bannerPhone'
            ? `<div><div class="pv pv-banner-phone"><b>November 2026</b><span>Spent $324.88</span></div><span class="tiny muted">Phone</span></div>`
            : `<div><div class="pv ${kind === 'bgPhone' ? 'pv-phone' : 'pv-laptop'}"><span class="pv-card"></span><span class="pv-card short"></span></div><span class="tiny muted">${kind === 'bgPhone' ? 'Phone' : 'Laptop'}</span></div>`}</div>
        </div></div>`,
      foot: `<button class="btn" data-cancel>Cancel</button><button class="btn primary" data-apply>Use this ${isBanner ? 'banner' : 'background'}</button>`,
      onClose: () => { if (!done) resolve(null); },
    });
    const stage = $('.imged-stage', el), cv = $('canvas', stage), ctx = cv.getContext('2d');

    // Geometry: image is drawn centred in the frame, scaled to cover it × zoom, offset by (ox, oy) in frame units (0..1).
    const dims = () => { const rotated = st.rot % 180 !== 0; return { iw: rotated ? img.height : img.width, ih: rotated ? img.width : img.height }; };
    function draw(target, W, H, quality = false) {
      const c = target.getContext('2d');
      const { iw, ih } = dims();
      const cover = Math.max(W / iw, H / ih) * st.zoom;
      c.save();
      c.clearRect(0, 0, W, H);
      c.filter = `brightness(${st.bright}%) contrast(${st.contrast}%) saturate(${st.sat}%)${st.blur ? ` blur(${st.blur * (W / 600)}px)` : ''}`;
      c.translate(W / 2 + st.ox * W, H / 2 + st.oy * H);
      c.rotate((st.rot * Math.PI) / 180);
      c.scale(cover, cover);
      c.imageSmoothingQuality = quality ? 'high' : 'medium';
      c.drawImage(img, -img.width / 2, -img.height / 2);
      c.restore();
    }
    // Keep the image covering the frame: limit offsets by how much the scaled image overhangs.
    function clamp() {
      const r = stage.getBoundingClientRect(), W = r.width || 600, H = r.height || W / st.aspect;
      const { iw, ih } = dims(); const s = Math.max(W / iw, H / ih) * st.zoom;
      const mx = Math.max(0, (iw * s - W) / 2 / W), my = Math.max(0, (ih * s - H) / 2 / H);
      st.ox = Math.max(-mx, Math.min(mx, st.ox)); st.oy = Math.max(-my, Math.min(my, st.oy));
    }
    let pvTimer;
    function render() {
      const r = stage.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
      cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
      clamp(); draw(cv, cv.width, cv.height);
      if (isBanner) stage.style.setProperty('--shade', st.shade);
      clearTimeout(pvTimer); pvTimer = setTimeout(previews, 120);
    }
    function output(maxW = P.outW) {
      const o = document.createElement('canvas'); o.width = maxW; o.height = Math.round(maxW / st.aspect);
      draw(o, o.width, o.height, true);
      return o.toDataURL('image/jpeg', 0.84);
    }
    function previews() {
      const url = output(700);
      $$('.pv', el).forEach(p => { p.style.backgroundImage = `url("${url}")`; p.style.setProperty('--shade', st.shade); });
    }
    stage.classList.toggle('banner-shade', isBanner);
    requestAnimationFrame(render);
    const ro = new ResizeObserver(() => render()); ro.observe(stage);

    // Pan & zoom (mouse, touch, pinch, wheel)
    const pts = new Map(); let last = null, pinch0 = null;
    stage.addEventListener('pointerdown', e => { stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); last = { x: e.clientX, y: e.clientY }; if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), z: st.zoom }; } });
    stage.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const r = stage.getBoundingClientRect();
      if (pts.size === 2 && pinch0) { const [a, b] = [...pts.values()]; st.zoom = Math.max(1, Math.min(4, pinch0.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch0.d)); syncInputs(); }
      else if (last) { st.ox += (e.clientX - last.x) / r.width; st.oy += (e.clientY - last.y) / r.height; last = { x: e.clientX, y: e.clientY }; }
      render();
    });
    const up = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch0 = null; last = pts.size ? [...pts.values()][0] : null; };
    stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
    stage.addEventListener('wheel', e => { e.preventDefault(); st.zoom = Math.max(1, Math.min(4, st.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))); syncInputs(); render(); }, { passive: false });

    const syncInputs = () => { $$('input[data-k]', el).forEach(i => { i.value = st[i.dataset.k]; }); $$('output[data-o]', el).forEach(o => { const k = o.dataset.o; o.textContent = k === 'zoom' ? (+st.zoom).toFixed(2) + '×' : k === 'blur' ? st.blur + 'px' : k === 'shade' ? Math.round(st.shade * 100) + '%' : st[k] + '%'; }); };
    syncInputs();
    el.addEventListener('input', e => { const k = e.target.dataset.k; if (!k) return; st[k] = +e.target.value; syncInputs(); render(); });
    el.addEventListener('click', e => {
      const a = e.target.closest('[data-aspect]');
      if (a) { st.aspect = +a.dataset.aspect; stage.style.setProperty("--ar", st.aspect); $$('[data-aspect]', el).forEach(b => b.setAttribute('aria-pressed', b === a)); requestAnimationFrame(render); }
      if (e.target.closest('[data-rot]')) { st.rot = (st.rot + 90) % 360; st.ox = st.oy = 0; render(); }
      if (e.target.closest('[data-reset]')) { Object.assign(st, { zoom: 1, ox: 0, oy: 0, rot: 0, bright: 100, contrast: 100, sat: 100, blur: 0, shade: 0.35 }); syncInputs(); render(); }
    });
    el.querySelector('[data-cancel]').onclick = () => closeSheet();
    el.querySelector('[data-apply]').onclick = () => {
      done = true; ro.disconnect();
      const image = output();
      closeSheet();
      resolve({ image, shade: st.shade, source: originalSrc, params: { ...st } });
    };
  });
}
