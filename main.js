document.addEventListener("DOMContentLoaded", () => {
    const EXTENSION_ID = "opmeopcambhfimffbomjgemehjkbbmji";
    const STORAGE_KEY_RESULTS_OPEN = "canalPartidos_resultadosOpen_v1";

    let currentStreamUrl = "";
    let hlsInstance = null;

    const btnReload = document.getElementById("btnReload");
    const reloadIcon = document.getElementById("reloadIcon");
    const btnResultados = document.getElementById("btnResultados");
    const btnCustomUrlNav = document.getElementById("btnCustomUrlNav");

    const resultadosPanel = document.getElementById("resultadosPanel");
    const streamContainer = document.getElementById("streamContainer");

    const urlModal = document.getElementById("urlModal");
    const customUrlInput = document.getElementById("customUrlInput");
    const clearInputBtn = document.getElementById("clearInputBtn");
    const cancelModalBtn = document.getElementById("cancelModal");
    const acceptModalBtn = document.getElementById("acceptModal");
    const closeModalX = document.getElementById("closeModalX");

    const liveClockElement = document.getElementById("liveClock");
    const clockZoneElement = document.getElementById("clockZone");

    function safeGet(key) {
        try {
            return window.localStorage.getItem(key);
        } catch {
            return null;
        }
    }

    function safeSet(key, value) {
        try {
            window.localStorage.setItem(key, value);
        } catch {}
    }

    function destroyHls() {
        if (hlsInstance) {
            hlsInstance.destroy();
            hlsInstance = null;
        }
    }

    function resolveStreamTarget(url) {
        const trimmed = url.trim();
        if (/\.(m3u8|mpd)(\?|#|$)/i.test(trimmed)) {
            return {
                mode: "extension",
                src: `chrome-extension://${EXTENSION_ID}/pages/player.html#${trimmed}`
            };
        }
        if (/\.(mp4|webm|ogg)(\?|#|$)/i.test(trimmed)) {
            return {
                mode: "video",
                src: trimmed
            };
        }
        return {
            mode: "iframe",
            src: trimmed
        };
    }

    /* Sincroniza dimensiones exactas del reproductor (extensión o enlace) ante cualquier cambio */
    function syncPlayerViewport() {
        const wrapper = streamContainer.querySelector(".iframe-wrapper");
        const mediaEl = wrapper ? wrapper.querySelector("iframe, video") : null;
        if (!wrapper || !mediaEl) return;

        const rect = streamContainer.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
            mediaEl.style.width = `${Math.floor(rect.width)}px`;
            mediaEl.style.height = `${Math.floor(rect.height)}px`;
        }

        window.dispatchEvent(new Event("resize"));
    }

    if ("ResizeObserver" in window && streamContainer) {
        const resizeObserver = new ResizeObserver(() => {
            requestAnimationFrame(syncPlayerViewport);
        });
        resizeObserver.observe(streamContainer);
    }

    window.addEventListener("resize", () => {
        requestAnimationFrame(syncPlayerViewport);
    });

    // 1. RECARGAR REPRODUCTOR (Giro completo 360°)
    btnReload.addEventListener("click", () => {
        if (reloadIcon) {
            reloadIcon.classList.remove("spin-360");
            void reloadIcon.offsetWidth;
            reloadIcon.classList.add("spin-360");
        }

        if (!currentStreamUrl) return;

        const videoEl = streamContainer.querySelector("video");
        if (videoEl) {
            videoEl.pause();
            videoEl.load();
            videoEl.play().catch(() => {});
            return;
        }

        const iframe = streamContainer.querySelector("iframe");
        if (iframe) {
            const currentSrc = iframe.src;
            iframe.src = "about:blank";
            setTimeout(() => {
                if (iframe.isConnected) {
                    iframe.src = currentSrc;
                    requestAnimationFrame(syncPlayerViewport);
                }
            }, 100);
        }
    });

    reloadIcon?.addEventListener("animationend", () => {
        reloadIcon.classList.remove("spin-360");
    });

    // 2. MOSTRAR / OCULTAR RESULTADOS (Mantiene el iframe intacto y reajusta el reproductor)
    btnResultados.addEventListener("click", () => {
        resultadosPanel.classList.toggle("hidden");
        const isOpen = !resultadosPanel.classList.contains("hidden");
        safeSet(STORAGE_KEY_RESULTS_OPEN, isOpen ? "1" : "0");

        requestAnimationFrame(() => {
            syncPlayerViewport();
            setTimeout(syncPlayerViewport, 120);
        });
    });

    if (safeGet(STORAGE_KEY_RESULTS_OPEN) === "1") {
        resultadosPanel.classList.remove("hidden");
    }

    // 3. MODAL DE URL PERSONALIZADA
    function openUrlModal() {
        customUrlInput.value = currentStreamUrl;
        urlModal.classList.remove("hidden");
        customUrlInput.focus();
    }

    function closeUrlModal() {
        urlModal.classList.add("hidden");
    }

    btnCustomUrlNav.addEventListener("click", openUrlModal);
    cancelModalBtn.addEventListener("click", closeUrlModal);
    closeModalX.addEventListener("click", closeUrlModal);

    clearInputBtn.addEventListener("click", () => {
        customUrlInput.value = "";
        customUrlInput.focus();
    });

    acceptModalBtn.addEventListener("click", () => {
        const newUrl = customUrlInput.value.trim();
        if (newUrl) {
            loadStream(newUrl);
        } else {
            clearStream();
        }
        closeUrlModal();
    });

    function bindCloseStream() {
        const btnClose = document.getElementById("btnCloseStream");
        if (btnClose) {
            btnClose.addEventListener("click", clearStream);
        }
    }

    function loadStream(url) {
        destroyHls();
        currentStreamUrl = url;
        const target = resolveStreamTarget(url);

        if (target.mode === "video") {
            streamContainer.innerHTML = `
                <div class="stream-controls" id="streamControls">
                    <button id="btnCloseStream" class="btn-close-stream" title="Cerrar Transmisión">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>
                <div class="iframe-wrapper">
                    <video id="streamVideo" controls autoplay playsinline></video>
                </div>
            `;
            bindCloseStream();

            const video = document.getElementById("streamVideo");
            if (/\.m3u8(\?|#|$)/i.test(url) && window.Hls && window.Hls.isSupported()) {
                hlsInstance = new window.Hls();
                hlsInstance.loadSource(url);
                hlsInstance.attachMedia(video);
                hlsInstance.on(window.Hls.Events.MANIFEST_PARSED, () => {
                    video.play().catch(() => {});
                });
            } else {
                video.src = target.src;
                video.play().catch(() => {});
            }
        } else {
            streamContainer.innerHTML = `
                <div class="stream-controls" id="streamControls">
                    <button id="btnCloseStream" class="btn-close-stream" title="Cerrar Transmisión">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>
                <div class="iframe-wrapper">
                    <iframe
                        src="${target.src}"
                        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                        allowfullscreen>
                    </iframe>
                </div>
            `;
            bindCloseStream();

            const iframe = streamContainer.querySelector("iframe");
            if (iframe) {
                iframe.addEventListener("load", () => {
                    syncPlayerViewport();
                    setTimeout(syncPlayerViewport, 150);
                });
            }
        }

        requestAnimationFrame(syncPlayerViewport);
    }

    function clearStream() {
        destroyHls();
        currentStreamUrl = "";
        streamContainer.innerHTML = `
            <div class="stream-controls hidden" id="streamControls">
                <button id="btnCloseStream" class="btn-close-stream" title="Cerrar Transmisión">
                    <i class="fa-solid fa-xmark"></i>
                </button>
            </div>
            <div class="placeholder" id="streamPlaceholder">
                <i class="fa-solid fa-circle-play placeholder-icon"></i>
                <span>Ingresa una URL Personalizada para iniciar</span>
            </div>
        `;
    }

    // RELOJ EN TIEMPO REAL CON LUXON
    function initLiveClock() {
        if (!liveClockElement || !window.luxon) return;

        const userTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (clockZoneElement) {
            clockZoneElement.textContent = userTimeZone;
        }

        function updateClock() {
            const now = window.luxon.DateTime.now().setZone(userTimeZone);
            liveClockElement.textContent = now.toFormat("HH:mm:ss");
        }

        updateClock();
        setInterval(updateClock, 1000);
    }

    initLiveClock();
});