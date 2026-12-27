'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const tapH5 = document.currentScript?.hasAttribute('data-tap-h5');
  const originalFetch = window.fetch.bind(window);
  let instance, starting = false, suspended = false, failed = false, progress = 0;
  const hallBundles = new Set();
  let waitingForGame = false, slowLoadTimer;
  const loading = $('loading'), safeArea = $('loading-safe-area'), logo = $('logo');
  const localized = {
    es: {
      preparing: 'Preparando la patrulla…', ready: 'Patrulla lista', retry: 'Recargar',
      hint: 'Disparo automático · Mantén para ralentizar el tiempo',
      progress: 'Progreso de carga', loading: `Cargando ${logo.alt}`,
      save: 'Cada navegador guarda su propio progreso.',
      storage: 'Este navegador no puede guardar el progreso. Abre el juego en una ventana normal de Safari o Chrome.',
      graphics: 'Se perdió la conexión gráfica. Recarga la página.',
      download: 'Se interrumpió la descarga. Comprueba tu conexión y recarga.',
      invalid: 'Los datos del juego están incompletos. Recarga la página.',
      unsupported: 'Usa una versión reciente de Safari o Chrome para jugar.',
      unavailable: 'El juego aún no está disponible. Inténtalo más tarde.',
      failed: 'No se pudo iniciar el juego. Recarga la página.',
      assets: 'Cargando recursos',
      slow: 'La carga continúa. Puedes esperar o recargar la página.',
    },
    en: {
      preparing: 'Preparing your patrol…', ready: 'Ready for patrol', retry: 'Reload',
      hint: 'Autofire · Hold for bullet time',
      progress: 'Loading progress', loading: `Loading ${logo.alt}`,
      save: 'Each browser saves its own progress.',
      storage: 'This browser cannot save progress. Open the game in a standard Safari or Chrome window.',
      graphics: 'The graphics connection was lost. Reload the page.',
      download: 'Download interrupted. Check your connection and reload.',
      invalid: 'The game data is incomplete. Reload the page.',
      unsupported: 'Use a recent version of Safari or Chrome to play.',
      unavailable: 'The game is not ready yet. Try again later.',
      failed: 'Could not start the game. Reload the page.',
      assets: 'Loading assets',
      slow: 'Still loading. You can wait or reload the page.',
    },
  };
  const defaultLogo = logo.getAttribute('src');
  const cnTrial = new URLSearchParams(location.search).get('preview') === 'iaa';
  let language = (navigator.language || 'en').toLowerCase().split('-')[0];
  const copy = (key, zh) => localized[language]?.[key] ?? zh;
  function applyLanguage(next) {
    language = Object.hasOwn(localized, next) || next === 'zh' ? next : 'en';
    document.documentElement.lang = language === 'zh' ? 'zh-CN' : language;
    if (logo.dataset.zh) {
      const chinese = language === 'zh';
      logo.alt = cnTrial ? '砰砰幽灵' : chinese ? '神枪手波迪' : 'Bodie Boo';
      logo.src = cnTrial ? logo.dataset.cn : chinese ? logo.dataset.zh : defaultLogo;
      document.title = logo.alt + (chinese || cnTrial ? ' · 网页试玩' : '');
      document.querySelector('meta[name="description"]').content = logo.alt + ' · ' + copy('hint', '开局自动攻击，长按进入子弹时间');
    }
    const hint = copy('hint', '开局自动攻击，长按进入子弹时间');
    $('control-hint').textContent = hint;
    $('play-hint').replaceChildren(hint, document.createElement('br'), copy('save', '推荐竖屏 · 各浏览器独立保存进度'));
    $('storage-warning').textContent = copy('storage', '当前浏览器无法持久保存进度，关闭页面后可能丢失。建议使用普通模式的 Safari 或 Chrome。');
    $('retry').textContent = copy('retry', '重新加载');
    $('progress').setAttribute('aria-label', copy('progress', '游戏加载进度'));
    loading.setAttribute('aria-label', copy('loading', `正在加载 ${logo.alt}`));
    $('game').setAttribute('aria-label', logo.alt);
    $('unity-canvas').setAttribute('aria-label', hint);
  }
  applyLanguage(language);
  $('status').textContent = copy('preparing', '正在准备巡夜…');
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
    let titleHeight = Math.min(column / ratio, safe.height * (wide ? .28 : .19));
    let titleY = top + safe.height * (wide ? .325 : .15);
    if (square) {
      // The scarf starts 30% down the square painting. Cover crops 44% of the excess above it.
      const side = Math.max(bounds.width, bounds.height);
      const skyBottom = side * .30 - (side - bounds.height) * .44;
      const titleTop = top + safe.height * .03;
      titleHeight = Math.min(column / ratio, safe.height * .24, Math.max(safe.height * .16, skyBottom - titleTop));
      titleY = titleTop + titleHeight / 2;
    }
    const unit = Math.min(column / 620, safe.height / (wide ? 690 : 790));
    const metrics = {
      '--u': unit,
      '--logo-x': x, '--logo-y': titleY,
      '--logo-w': titleHeight * ratio, '--logo-h': titleHeight,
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
    // Unity reports the main download. Hall requests and the first playable state follow.
    progress = Math.max(progress, Math.min(1, value));
    const percent = Math.floor(progress * 100);
    $('progress').setAttribute('aria-valuenow', String(percent));
    $('progress-fill').style.width = `${progress * 100}%`;
    $('progress-fill').classList.toggle('empty', progress === 0);
    $('percent').textContent = `${percent}%`;
  }
  let phase = '';
  function tapStage(message, value) {
    if (!tapH5 || failed || progress === 1 || phase === message) return;
    phase = message;
    $('status').textContent = phase;
    setProgress(value);
    clearTimeout(slowLoadTimer);
    slowLoadTimer = setTimeout(() => {
      offerReload(phase + '用时较长，可继续等待或重新加载。');
    }, 30000);
  }
  function offerReload(message) {
    $('error').textContent = message;
    $('error').classList.remove('hidden');
    $('retry').classList.remove('hidden');
    document.querySelector('.loading-progress').classList.add('hidden');
  }
  function fail(message) {
    failed = true;
    waitingForGame = false;
    clearTimeout(slowLoadTimer);
    offerReload(message);
  }
  function showLoadingProgress() {
    clearTimeout(slowLoadTimer);
    $('error').textContent = '';
    $('error').classList.add('hidden');
    $('retry').classList.add('hidden');
    document.querySelector('.loading-progress').classList.remove('hidden');
    if (!waitingForGame) return;
    if (tapH5) {
      tapStage(hallBundles.size ? '正在加载大厅 ' + hallBundles.size + '/4' : '正在进入游戏', .92);
      return;
    }
    // Slow startup is recoverable. Keep accepting the game's ready signal.
    slowLoadTimer = setTimeout(() => {
      offerReload(copy('slow', '游戏仍在加载，可以继续等待或重新加载。'));
    }, 60000);
  }
  function revealGameIfReady() {
    if (!waitingForGame || !window.noonWebState?.ready) return;
    waitingForGame = false;
    showLoadingProgress();
    setProgress(1);
    $('status').textContent = copy('ready', '巡夜准备完成');
    requestAnimationFrame(() => {
      if (failed) return;
      loading.classList.add('done');
      if (!document.hidden) $('unity-canvas').focus({ preventScroll: true });
    });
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
  $('unity-canvas').addEventListener('webglcontextlost', event => { event.preventDefault(); fail(copy('graphics', '浏览器暂时失去图形连接，请重新加载。')); loading.classList.remove('done'); layoutLoading(); });
  $('retry').addEventListener('click', () => location.reload());
  function installChunkFetch(files) {
    const base = new URL('./', location.href);
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      const key = url.pathname.startsWith(base.pathname) ? url.pathname.slice(base.pathname.length) : '';
      if (url.origin === base.origin && !failed && progress < 1) {
        const part = /^StreamingAssets\/noon-art\/(home|activities|pages|campaign)-[a-f0-9]{20}\.bundle$/.exec(key);
        if (part && !hallBundles.has(part[1])) {
          hallBundles.add(part[1]);
          if (waitingForGame) showLoadingProgress();
          setProgress((90 + 2 * hallBundles.size) / 100);
          $('status').textContent = copy('assets', '正在加载资源') + ' ' + hallBundles.size + '/4';
        }
      }
      const entry = url.origin === base.origin && Object.hasOwn(files, key) ? files[key] : undefined;
      if (!entry) return originalFetch(input, init);
      const signal = init?.signal || (input instanceof Request ? input.signal : undefined);
      const stream = new ReadableStream({
        async start(controller) {
          try {
            for (const part of entry.parts) {
              const response = await originalFetch(part.url, { signal });
              if (!response.ok) throw new Error(copy('download', '资源下载中断，请重新加载。'));
              const bytes = new Uint8Array(await response.arrayBuffer());
              if (bytes.byteLength !== part.bytes) throw new Error(copy('invalid', '资源不完整，请重新加载。'));
              const digest = await crypto.subtle.digest('SHA-256', bytes);
              const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
              if (hash !== part.sha256) throw new Error(copy('invalid', '资源校验未通过，请重新加载。'));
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
      tapStage('正在检查存档', 0);
      try {
        const probe = new Promise((resolve, reject) => {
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
        if (tapH5) {
          await Promise.race([probe, new Promise((_, reject) => setTimeout(reject, 2500))]);
        } else await probe;
      } catch { $('storage-warning').classList.remove('hidden'); }
      if (!window.WebAssembly || !document.createElement('canvas').getContext('webgl2')) throw new Error(copy('unsupported', '此浏览器不支持游戏所需的图形功能，请使用新版 Safari 或 Chrome。'));
      tapStage('正在读取配置', .02);
      const response = await originalFetch('build.json', { cache: 'no-cache' });
      if (!response.ok) throw new Error(copy('unavailable', '游戏资源尚未就绪，请稍后重试。'));
      const build = await response.json();
      installChunkFetch(build.chunked || {});
      tapStage('正在载入引擎', .04);
      const config = { ...build.config, autoSyncPersistentDataPath: true,
        devicePixelRatio: Math.min(devicePixelRatio || 1, 2),
        matchWebGLToCanvasSize: true,
        showBanner(message, type) { if (type === 'error') fail(copy('failed', '游戏遇到问题，请重新加载。')); else console.warn(message); }
      };
      // Only the Mac's opt-in local phone preview supplies this list. The hosted
      // game continues to request its bundles on demand through Unity.
      if (build.previewArt && !tapH5 && location.protocol === 'http:') {
        const assets = await Promise.all(build.previewArt.map(async ({file, bytes}) => {
          if (!/^(home|activities|pages|campaign)-[a-f0-9]{20}\.bundle$/.test(file)) {
            throw new Error(copy('invalid', '美术资源名称无效，请重新加载。'));
          }
          const response = await originalFetch('./StreamingAssets/noon-art/' + file);
          if (!response.ok) throw new Error(copy('download', '资源下载中断，请重新加载。'));
          const data = new Uint8Array(await response.arrayBuffer());
          if (data.length !== bytes) throw new Error(copy('invalid', '资源不完整，请重新加载。'));
          return {file, data};
        }));
        config.preRun = [runtime => {
          runtime.FS_createPath('/', 'noon-preview', true, true);
          for (const {file, data} of assets) runtime.FS_createDataFile('/noon-preview', file, data, true, false, true);
        }];
      }
      await new Promise((resolve, reject) => {
        const script = document.createElement('script'); script.src = build.loader;
        script.onload = resolve; script.onerror = () => reject(new Error(copy('download', '下载失败，请检查网络后重试。'))); document.head.appendChild(script);
      });
      if (tapH5) {
        config.cacheControl = () => 'no-store';
        config.devicePixelRatio = Math.min(config.devicePixelRatio, 1440 / Math.max(1, $('unity-canvas').clientHeight));
        config.onAbort = () => fail('游戏启动中断，请重新加载。');
      }
      tapStage('正在读取资源', .06);
      instance = await createUnityInstance($('unity-canvas'), config, value => {
        if (hallBundles.size || failed) return;
        if (tapH5) {
          if (value >= 1) tapStage('正在启动游戏', .91);
          else if (value >= .9) tapStage('正在初始化引擎', .85);
          else setProgress(.06 + .86 * value);
          return;
        }
        setProgress(Math.min(.9, value));
        $('status').textContent = copy('preparing', '正在准备巡夜…');
      });
      window.noonUnity = instance;
      if (failed) return;
      waitingForGame = true;
      showLoadingProgress();
      revealGameIfReady();
    } catch (error) { console.error(error); fail(error.message || copy('failed', '加载失败，请检查网络后重试。')); }
  }
  // Loading itself needs no gesture. Unity unlocks audio on the first actual game input.
  if (tapH5) {
    window.addEventListener('unhandledrejection', event => {
      if (progress < 1 && !failed && /WebAssembly|wasm|out of memory|RuntimeError/i.test(String(event.reason))) {
        fail(phase + '时引擎异常，请重新加载。');
      }
    });
  }
  start();
  window.addEventListener('noon-state', () => {
    if (!document.hidden) suspended = false;
    const next = window.noonWebState?.language;
    if (next && next !== language) applyLanguage(next);
    revealGameIfReady();
  });
})();
