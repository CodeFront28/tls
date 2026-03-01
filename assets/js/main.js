// assets/js/main.js
(() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  // ------------------------------------------------------------
  // Preloader UI (создаем, если в HTML нет)
  // ------------------------------------------------------------
  function ensurePreloader() {
    let pre = $(".preloader");
    if (pre) return pre;

    pre = document.createElement("div");
    pre.className = "preloader";
    pre.innerHTML = `
      <div class="preloader__inner">
        <div class="loader"></div>
        <p>Loading...</p>
      </div>
    `;
    document.body.appendChild(pre);
    return pre;
  }

  function hidePreloader(pre) {
    if (!pre) return;
    pre.classList.add("hide");
    setTimeout(() => {
      try {
        pre.remove();
      } catch {}
    }, 650);
  }

  // ------------------------------------------------------------
  // Загрузка ресурсов (img + background-image + video loadeddata)
  // ------------------------------------------------------------
  function getBgImageUrls() {
    const urls = new Set();

    $$("*").forEach((el) => {
      const cs = getComputedStyle(el);
      const bg = cs.backgroundImage;
      if (!bg || bg === "none") return;

      const re = /url\((['"]?)(.*?)\1\)/g;
      let m;
      while ((m = re.exec(bg))) {
        const u = m[2];
        if (u && !u.startsWith("data:")) urls.add(u);
      }
    });

    return Array.from(urls);
  }

  function waitImage(src) {
    return new Promise((res) => {
      const img = new Image();
      img.onload = () => res();
      img.onerror = () => res(); // не блокируем весь сайт из-за одной битой картинки
      img.src = src;
    });
  }

  function waitDomImages() {
    const imgs = Array.from(document.images || []);
    if (imgs.length === 0) return Promise.resolve();

    return Promise.all(
      imgs.map(
        (img) =>
          new Promise((res) => {
            if (img.complete) return res();
            img.addEventListener("load", res, { once: true });
            img.addEventListener("error", res, { once: true });
          }),
      ),
    );
  }

  function waitBgImages() {
    const urls = getBgImageUrls();
    if (urls.length === 0) return Promise.resolve();
    return Promise.all(urls.map(waitImage));
  }

  function waitVideoReady(video) {
    return new Promise((res) => {
      if (!video) return res();
      // loadeddata = есть первый кадр
      if (video.readyState >= 2) return res();
      video.addEventListener("loadeddata", res, { once: true });
      video.addEventListener("error", res, { once: true });
    });
  }

  function withTimeout(promise, ms) {
    return Promise.race([promise, new Promise((res) => setTimeout(res, ms))]);
  }

  // ------------------------------------------------------------
  // ВАЖНО: критический прелоад только для START
  // endVideo грузим в фоне и гарантируем готовность к свопу
  // ------------------------------------------------------------
  async function preloadCritical({ startVideo }) {
    try {
      if (startVideo) startVideo.preload = "auto";
    } catch {}

    try {
      startVideo?.load?.();
    } catch {}

    // Не держим прелоадер вечность — на мобилках видео может тупить
    // но даже если таймаут сработал, дальше мы всё равно гарантируем своп.
    await withTimeout(
      Promise.all([waitDomImages(), waitBgImages(), waitVideoReady(startVideo)]),
      7000, // потолок прелоадера (можешь поставить 5000-8000)
    );
  }

  function startBackgroundEndLoad(endVideo) {
    if (!endVideo) return Promise.resolve(false);

    try {
      // лучше не "none" — пусть грузит, но уже после прелоадера
      endVideo.preload = "auto";
    } catch {}

    try {
      endVideo.load?.();
    } catch {}

    return waitVideoReady(endVideo)
      .then(() => true)
      .catch(() => false);
  }

  function isVideoReady(v) {
    // HAVE_CURRENT_DATA (2) — есть текущий кадр => можно показывать без чёрного
    return !!v && v.readyState >= 2;
  }

  // ------------------------------------------------------------
  // Твой код (почти без изменений)
  // ------------------------------------------------------------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function pickStoneColor(stone) {
    const path = stone.querySelector("svg path[fill]");
    const fill = path?.getAttribute("fill");
    if (fill && fill !== "none" && fill !== "transparent") return fill;

    const anyPath = stone.querySelector("svg path");
    if (anyPath) {
      const cs = getComputedStyle(anyPath);
      if (cs.fill && cs.fill !== "none") return cs.fill;
    }
    return "#9CFFF5";
  }

  function setupStableScrambleLayer(el) {
    const finalText = el.textContent;
    el.textContent = "";

    const finalSpan = document.createElement("span");
    finalSpan.className = "final";
    finalSpan.textContent = finalText;

    const scrambleSpan = document.createElement("span");
    scrambleSpan.className = "scramble";
    scrambleSpan.textContent = finalText;

    el.append(finalSpan, scrambleSpan);

    return { finalText, finalSpan, scrambleSpan };
  }

  function scrambleText(scrambleSpan, finalText, durationMs, opts = {}) {
    const charset = (
      opts.charset || "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*+-/=<>"
    ).split("");
    const keepSpaces = opts.keepSpaces ?? true;

    const len = finalText.length;
    const start = performance.now();
    let rafId = 0;

    const tick = (now) => {
      const t = clamp((now - start) / durationMs, 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      const locked = Math.floor(eased * len);

      let out = "";
      for (let i = 0; i < len; i++) {
        const ch = finalText[i];

        if (keepSpaces && ch === " ") {
          out += " ";
          continue;
        }

        if (i < locked) out += ch;
        else out += charset[(Math.random() * charset.length) | 0];
      }

      scrambleSpan.textContent = out;

      if (t < 1) rafId = requestAnimationFrame(tick);
      else scrambleSpan.textContent = finalText;
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }

  function startStonesAfterSwap(stonesWrap, stones, totalStonesMs = 1200) {
    stonesWrap.classList.remove("svg-on");
    stones.forEach((s) => s.classList.remove("is-in"));

    const moveDurMs = 700;
    const svgDelayMs = 1000;

    const n = stones.length;
    const flyWindow = Math.max(totalStonesMs, n * 160);
    const step = n > 1 ? (flyWindow - moveDurMs) / (n - 1) : 0;

    stones.forEach((stone, i) => {
      setTimeout(() => stone.classList.add("is-in"), i * step);
    });

    const lastFinish = (n > 1 ? (n - 1) * step : 0) + moveDurMs;

    setTimeout(
      () => stonesWrap.classList.add("svg-on"),
      lastFinish + svgDelayMs,
    );
  }

  // ------------------------------------------------------------
  // Главный старт: прелоадер -> запуск анимаций
  // ------------------------------------------------------------
  async function init() {
    const preloader = ensurePreloader();

    const startVideo = $(".hero__start");
    const endVideo = $(".hero__end");
    const colorEl = $("h1 .color");
    const stonesWrap = $(".stones");
    const stones = stonesWrap ? $$(".stones > div") : [];

    if (
      !startVideo ||
      !endVideo ||
      !colorEl ||
      !stonesWrap ||
      stones.length === 0
    ) {
      hidePreloader(preloader);
      return;
    }

    // 1) ПРЕЛОАД ТОЛЬКО КРИТИЧНОГО (start + картинки/фоны)
    await preloadCritical({ startVideo });

    // 2) скрываем прелоадер и только потом запускаем
    hidePreloader(preloader);

    // 3) init stones glow
    stones.forEach((stone) => {
      const color = pickStoneColor(stone);
      stone.style.setProperty("--glow", color);
    });

    // end video держим скрытым
    endVideo.style.opacity = "0";
    endVideo.currentTime = 0;
    try {
      endVideo.pause();
    } catch {}

    // scramble layer
    const { finalText, scrambleSpan } = setupStableScrambleLayer(colorEl);

    // 4) начинаем грузить endVideo в фоне сразу после старта UI
    const endReadyPromise = startBackgroundEndLoad(endVideo);

    // ---------- timeline ----------
    async function run() {
      // Чтобы не пропустить ended (на всякий), повесим listener заранее
      let swapped = false;

      const doSwap = async () => {
        if (swapped) return;
        swapped = true;

        // гарантируем готовность endVideo:
        // если не готово — замораживаем последний кадр start и ждём
        if (!isVideoReady(endVideo)) {
          try {
            startVideo.pause();
          } catch {}
          await endReadyPromise;
        }

        if (!isVideoReady(endVideo)) {
          // крайний фолбэк: если endVideo вообще не загрузилось
          // (битый файл/сеть). Не делаем черный экран — просто зациклим start.
          try {
            startVideo.loop = true;
            await startVideo.play();
          } catch {}
          return;
        }

        // мгновенный своп
        startVideo.style.transition = "opacity 1ms linear";
        endVideo.style.transition = "opacity 1ms linear";

        startVideo.style.opacity = "0";
        endVideo.style.opacity = "1";

        // иногда на iOS полезно выставить currentTime только если это разрешено
        try {
          endVideo.currentTime = 0;
        } catch {}

        try {
          await endVideo.play();
        } catch {}

        // Камни только после появления второго видео
        requestAnimationFrame(() => {
          requestAnimationFrame(() =>
            startStonesAfterSwap(stonesWrap, stones, 1400),
          );
        });
      };

      startVideo.addEventListener("ended", doSwap, { once: true });

      // стартуем первое видео
      try {
        await startVideo.play();
      } catch {}

      // получаем длительность первого
      const duration = await new Promise((res) => {
        if (Number.isFinite(startVideo.duration) && startVideo.duration > 0)
          return res(startVideo.duration);

        startVideo.addEventListener(
          "loadedmetadata",
          () => res(startVideo.duration || 5),
          { once: true },
        );
      });

      const totalMs = duration * 1000;

      // scramble ровно на длительность первого видео
      const stopScramble = scrambleText(scrambleSpan, finalText, totalMs, {
        keepSpaces: true,
      });

      // Когда свопаем — фиксируем текст
      startVideo.addEventListener(
        "ended",
        () => {
          try {
            stopScramble();
          } catch {}
          scrambleSpan.textContent = finalText;
        },
        { once: true },
      );

      // Доп. страховка: если ended по какой-то причине не приходит (редко, но бывает),
      // делаем своп по таймеру (±10%)
      const safetyMs = Math.max(500, Math.floor(totalMs * 1.1));
      setTimeout(() => {
        if (!swapped) doSwap();
      }, safetyMs);
    }

    run();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
