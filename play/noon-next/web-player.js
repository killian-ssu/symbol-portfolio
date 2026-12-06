'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const originalFetch = window.fetch.bind(window);
  let instance, starting = false, suspended = false, failed = false, progress = 0;
  const loading = $('loading'), safeArea = $('loading-safe-area'), logo = $('logo');
  function layoutLoading() {
    if (loading.classList.contains('done')) return;
    const bounds = loading.getBoundingClientRect(), safe = safeArea.getBoundingClientRect();
    const aspect = bounds.width / bounds.height;
    const wide = aspect >= 1.52, square = !wide && aspect >= .67;
    const spread = Math.max(0, Math.min(1, (aspect - 1.52) / .18));
    const column = safe.width * (wide ? .39 + .04 * spread : square ? .72 : .86);
    const x = safe.left - bounds.left + safe.width * (wide ? .236 + .032 * spread : .5);
    const top = safe.top - bounds.top;
    const ratio = logo.naturalHeight ? logo.naturalWidth / logo.naturalHeight : 2.2;
    const titleWidth = Math.min(column, safe.height * (wide ? .28 : square ? .16 : .19) * ratio);
    const unit = Math.min(column / 620, safe.height / (wide ? 690 : 790));
    const metrics = {
      '--u': unit,
      '--logo-x': x, '--logo-y': top + safe.height * (wide ? .325 : square ? .13 : .15),
      '--logo-w': titleWidth, '--logo-h': titleWidth / ratio,
      '--footer-x': x, '--footer-y': top + safe.height * (wide ? .72 : .918) - 67 * unit,
    };
    for (const [property, value] of Object.entries(metrics)) loading.style.setProperty(property, `${value}px`);
    loading.style.setProperty('--cover-x', `${70 - 6 * spread}%`);
  }
  layoutLoading();
  const layoutObserver = new ResizeObserver(layoutLoading);
  layoutObserver.observe(loading);
  layoutObserver.observe(safeArea);
  logo.addEventListener('load', layoutLoading);
  function setProgress(value) {
    // Unity's download/decompression callbacks are the only source of progress.
    progress = Math.max(progress, Math.min(1, value));
    const percent = Math.floor(progress * 100);
    $('progress').setAttribute('aria-valuenow', String(percent));
    $('progress-fill').style.width = `${progress * 100}%`;
    $('progress-fill').classList.toggle('empty', progress === 0);
    $('percent').textContent = `${percent}%`;
  }
  function fail(message) {
    failed = true;
    $('error').textContent = message;
    $('error').classList.remove('hidden');
    $('retry').classList.remove('hidden');
    document.querySelector('.loading-progress').classList.add('hidden');
  }
  function suspend() {
    if (!instance || suspended) return;
    suspended = true;
    instance.SendMessage('NoonWebPlatform', 'SuspendForBrowser');
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) suspend(); else suspended = false; });
  window.addEventListener('pagehide', suspend);
  window.addEventListener('blur', suspend);
  window.addEventListener('focus', () => { suspended = false; });
  $('unity-canvas').addEventListener('webglcontextlost', event => { event.preventDefault(); fail('浏览器暂时失去图形连接，请重新加载。'); loading.classList.remove('done'); layoutLoading(); });
  $('retry').addEventListener('click', () => location.reload());
  function installChunkFetch(files) {
    const base = new URL('./', location.href);
    window.fetch = async (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input.url, location.href);
      const key = url.pathname.startsWith(base.pathname) ? url.pathname.slice(base.pathname.length) : '';
      const entry = url.origin === base.origin && Object.hasOwn(files, key) ? files[key] : undefined;
      if (!entry) return originalFetch(input, init);
      const signal = init?.signal || (input instanceof Request ? input.signal : undefined);
      const stream = new ReadableStream({
        async start(controller) {
          try {
            for (const part of entry.parts) {
              const response = await originalFetch(part.url, { signal });
              if (!response.ok) throw new Error('资源下载中断，请重新加载。');
              const bytes = new Uint8Array(await response.arrayBuffer());
              if (bytes.byteLength !== part.bytes) throw new Error('资源不完整，请重新加载。');
              const digest = await crypto.subtle.digest('SHA-256', bytes);
              const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
              if (hash !== part.sha256) throw new Error('资源校验未通过，请重新加载。');
              controller.enqueue(bytes);
            }
            controller.close();
          } catch (error) { controller.error(error); }
        }
      });
      return new Response(stream, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(entry.bytes) } });
    };
  }
  async function start() {
    if (starting) return; starting = true;
    try {
      try {
        await new Promise((resolve, reject) => {
          const request = indexedDB.open('NoonStorageCapability', 1);
          request.onupgradeneeded = () => request.result.createObjectStore('probe');
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
            const db = request.result, tx = db.transaction('probe', 'readwrite');
            tx.objectStore('probe').put(1, 'ready');
            tx.oncomplete = () => { db.close(); resolve(); };
            tx.onerror = () => { db.close(); reject(tx.error); };
          };
        });
      } catch { $('storage-warning').classList.remove('hidden'); }
      if (!window.WebAssembly || !document.createElement('canvas').getContext('webgl2')) throw new Error('此浏览器不支持游戏所需的图形功能，请使用新版 Safari 或 Chrome。');
      const response = await originalFetch('build.json', { cache: 'no-cache' });
      if (!response.ok) throw new Error('游戏资源尚未就绪，请稍后重试。');
      const build = await response.json();
      installChunkFetch(build.chunked || {});
      const config = { ...build.config, autoSyncPersistentDataPath: true,
        devicePixelRatio: Math.min(devicePixelRatio || 1, 2),
        matchWebGLToCanvasSize: true,
        showBanner(message, type) { if (type === 'error') fail('游戏遇到问题，请重新加载。'); else console.warn(message); }
      };
      await new Promise((resolve, reject) => {
        const script = document.createElement('script'); script.src = build.loader;
        script.onload = resolve; script.onerror = () => reject(new Error('下载失败，请检查网络后重试。')); document.head.appendChild(script);
      });
      instance = await createUnityInstance($('unity-canvas'), config, value => {
        setProgress(Math.min(.99, value));
        $('status').textContent = '正在准备巡夜…';
      });
      window.noonUnity = instance;
      // Keep the poster over Unity's internal boot until the real home screen is ready.
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => { cleanup(); reject(new Error('进入巡夜超时，请重新加载。')); }, 60000);
        const ready = () => { if (window.noonWebState?.ready) { cleanup(); resolve(); } };
        function cleanup() { clearTimeout(timeout); window.removeEventListener('noon-state', ready); }
        window.addEventListener('noon-state', ready); ready();
      });
      if (failed) return;
      setProgress(1);
      $('status').textContent = '巡夜准备完成';
      // Start the shared short fade after a rendered readiness boundary.
      await new Promise(resolve => requestAnimationFrame(resolve));
      $('loading').classList.add('done');
      if (!document.hidden) $('unity-canvas').focus({ preventScroll: true });
    } catch (error) { console.error(error); fail(error.message || '加载失败，请检查网络后重试。'); }
  }
  // Loading itself needs no gesture. Unity unlocks audio on the first actual game input.
  start();
  window.addEventListener('noon-state', () => { if (!document.hidden) suspended = false; });
})();
