document.addEventListener("DOMContentLoaded", () => {
    const EXTENSION_ID = "opmeopcambhfimffbomjgemehjkbbmji";
    const EXTENSION_PLAYER_PREFIX = `chrome-extension://${EXTENSION_ID}/pages/player.html#`;
    const STORAGE_KEY_RESULTS_OPEN = "canalPartidos_resultadosOpen_v1";
    const STORAGE_KEY_DRAG_ENABLED = "canalPartidos_dragEnabled_v1";

    let currentStreamUrl = "";
    let hlsInstance = null;

    const btnReload = document.getElementById("btnReload");
    const reloadIcon = document.getElementById("reloadIcon");
    const btnResultados = document.getElementById("btnResultados");
    const btnToggleDrag = document.getElementById("btnToggleDrag");
    const btnCustomUrlNav = document.getElementById("btnCustomUrlNav");

    const resultadosPanel = document.getElementById("resultadosPanel");
    const panelResizer = document.getElementById("panelResizer");
    const streamContainer = document.getElementById("streamContainer");
    const viewerSection = document.getElementById("viewer");

    const urlModal = document.getElementById("urlModal");
    const customUrlInput = document.getElementById("customUrlInput");
    const copyInputBtn = document.getElementById("copyInputBtn");
    const clearInputBtn = document.getElementById("clearInputBtn");
    const cancelModalBtn = document.getElementById("cancelModal");
    const acceptModalBtn = document.getElementById("acceptModal");
    const closeModalX = document.getElementById("closeModalX");

    const liveClockElement = document.getElementById("liveClock");
    const clockZoneElement = document.getElementById("clockZone");

    let copyResetTimer = null;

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

    /* Mejora del manejo de la extensión: evita doble prefijo, normaliza espacios y protege '#' internos */
    function buildExtensionPlayerUrl(rawUrl) {
        const trimmed = rawUrl.trim();
        if (trimmed.startsWith(EXTENSION_PLAYER_PREFIX)) {
            return trimmed;
        }
        const safeHashTarget = trimmed.replace(/#/g, "%23");
        return `${EXTENSION_PLAYER_PREFIX}${safeHashTarget}`;
    }

    function isExtensionStreamUrl(url) {
        const trimmed = url.trim();
        return (
            trimmed.startsWith(`chrome-extension://${EXTENSION_ID}/`) ||
            /\.(m3u8|mpd)(\?|#|$)/i.test(trimmed) ||
            trimmed.includes(".m3u8")
        );
    }

    function resolveStreamTarget(url) {
        const trimmed = url.trim();
        if (isExtensionStreamUrl(trimmed)) {
            return {
                mode: "extension",
                src: buildExtensionPlayerUrl(trimmed)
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

    /* Sincroniza dimensiones del reproductor respetando el ocultado de la barra de la extensión */
    function syncPlayerViewport() {
        const wrapper = streamContainer.querySelector(".iframe-wrapper");
        const mediaEl = wrapper ? wrapper.querySelector("iframe, video") : null;
        if (!wrapper || !mediaEl) return;

        const rect = streamContainer.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
            const isIframe = mediaEl.tagName === "IFRAME";
            const isActive = streamContainer.matches(":hover") || streamContainer.classList.contains("is-scroll-active");
            const hideExtensionBar = isIframe && !isActive;

            mediaEl.style.width = hideExtensionBar
                ? `${Math.floor(rect.width) + 18}px`
                : `${Math.floor(rect.width)}px`;
            mediaEl.style.marginRight = hideExtensionBar ? "-18px" : "0px";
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
            const target = resolveStreamTarget(currentStreamUrl);
            const currentSrc = target.mode === "extension" ? target.src : iframe.src;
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

    // 2. MOSTRAR / OCULTAR RESULTADOS, BOTÓN VERDE/BLANCO Y DIVISOR ARRASTRABLE (MÁX. 150 PX A LA IZQUIERDA)
    const MAX_LEFT_DRAG_PX = 150;
    let isDragEnabled = false;
    let basePanelWidth = 0;
    let baseMobileWidth = 0;
    let currentLeftOffset = 0;

    function resetPanelSizes() {
        currentLeftOffset = 0;
        resultadosPanel.style.width = "";
        const mobileFrame = resultadosPanel.querySelector(".mobile-frame");
        if (mobileFrame) {
            mobileFrame.style.width = "";
            mobileFrame.style.maxWidth = "";
        }
    }

    function syncDragButtonUI() {
        if (btnToggleDrag) {
            btnToggleDrag.classList.toggle("is-enabled", isDragEnabled);
            btnToggleDrag.classList.toggle("is-disabled", !isDragEnabled);

            const label = btnToggleDrag.querySelector("span");
            if (label) {
                label.textContent = isDragEnabled ? "ON" : "OFF";
            }

            btnToggleDrag.title = isDragEnabled
                ? `Arrastre Habilitado (Máx. ${MAX_LEFT_DRAG_PX} px)`
                : "Arrastre Deshabilitado";
        }

        if (panelResizer) {
            panelResizer.classList.toggle("is-locked", !isDragEnabled);
            panelResizer.title = isDragEnabled
                ? `Arrastrar hacia la izquierda (Máx. ${MAX_LEFT_DRAG_PX} px)`
                : "Arrastre Deshabilitado";
        }
    }

    function syncResizerVisibility() {
        const isOpen = !resultadosPanel.classList.contains("hidden");
        if (panelResizer) {
            panelResizer.classList.toggle("hidden", !isOpen);
        }
        if (!isOpen) {
            resetPanelSizes();
        }
    }

    btnToggleDrag?.addEventListener("click", () => {
        isDragEnabled = !isDragEnabled;
        safeSet(STORAGE_KEY_DRAG_ENABLED, isDragEnabled ? "1" : "0");

        if (!isDragEnabled) {
            resetPanelSizes();
            requestAnimationFrame(syncPlayerViewport);
        }

        syncDragButtonUI();
    });

    btnResultados.addEventListener("click", () => {
        resultadosPanel.classList.toggle("hidden");
        const isOpen = !resultadosPanel.classList.contains("hidden");
        safeSet(STORAGE_KEY_RESULTS_OPEN, isOpen ? "1" : "0");
        syncResizerVisibility();

        requestAnimationFrame(() => {
            syncPlayerViewport();
            setTimeout(syncPlayerViewport, 120);
        });
    });

    if (safeGet(STORAGE_KEY_RESULTS_OPEN) === "1") {
        resultadosPanel.classList.remove("hidden");
    }
    syncDragButtonUI();
    syncResizerVisibility();

    if (panelResizer && resultadosPanel) {
        let isDragging = false;
        let startX = 0;
        let startOffset = 0;

        panelResizer.addEventListener("mousedown", (e) => {
            if (!isDragEnabled || e.button !== 0 || window.innerWidth <= 900) return;
            e.preventDefault();

            if (currentLeftOffset === 0) {
                basePanelWidth = resultadosPanel.getBoundingClientRect().width;
                const mobileFrame = resultadosPanel.querySelector(".mobile-frame");
                baseMobileWidth = mobileFrame ? mobileFrame.getBoundingClientRect().width : 0;
            }

            isDragging = true;
            startX = e.clientX;
            startOffset = currentLeftOffset;

            panelResizer.classList.add("is-dragging");
            document.body.classList.add("is-resizing-panel");
        });

        window.addEventListener("mousemove", (e) => {
            if (!isDragging || !isDragEnabled) return;

            const deltaLeft = startX - e.clientX;
            const nextOffset = Math.min(
                MAX_LEFT_DRAG_PX,
                Math.max(0, startOffset + deltaLeft)
            );

            if (nextOffset !== currentLeftOffset) {
                currentLeftOffset = nextOffset;
                resultadosPanel.style.width = `${basePanelWidth + currentLeftOffset}px`;

                const mobileFrame = resultadosPanel.querySelector(".mobile-frame");
                if (mobileFrame && baseMobileWidth > 0) {
                    const nextMobileWidth = baseMobileWidth + currentLeftOffset;
                    mobileFrame.style.maxWidth = `${nextMobileWidth}px`;
                    mobileFrame.style.width = `${nextMobileWidth}px`;
                }

                requestAnimationFrame(syncPlayerViewport);
            }
        });

        window.addEventListener("mouseup", () => {
            if (!isDragging) return;
            isDragging = false;
            panelResizer.classList.remove("is-dragging");
            document.body.classList.remove("is-resizing-panel");
            requestAnimationFrame(syncPlayerViewport);
        });

        panelResizer.addEventListener("dblclick", () => {
            if (!isDragEnabled) return;
            resetPanelSizes();
            requestAnimationFrame(syncPlayerViewport);
        });

        window.addEventListener("resize", () => {
            if (!isDragging && currentLeftOffset === 0) {
                resetPanelSizes();
            }
        });
    }

    // 3. MODAL DE URL PERSONALIZADA + BOTÓN COPIAR / COPIADO
    function resetCopyButtonState() {
        if (!copyInputBtn) return;
        clearTimeout(copyResetTimer);
        copyInputBtn.classList.remove("is-copied");
        copyInputBtn.title = "Copiar enlace";
        const icon = copyInputBtn.querySelector("i");
        if (icon) {
            icon.className = "fa-regular fa-copy";
        }
    }

    function syncCopyButtonState() {
        if (!copyInputBtn || !customUrlInput) return;
        const hasLink = customUrlInput.value.trim().length > 0;
        copyInputBtn.disabled = !hasLink;
        if (!hasLink) {
            resetCopyButtonState();
        }
    }

    function openUrlModal() {
        customUrlInput.value = currentStreamUrl;
        syncCopyButtonState();
        urlModal.classList.remove("hidden");
        customUrlInput.focus();
    }

    function closeUrlModal() {
        resetCopyButtonState();
        urlModal.classList.add("hidden");
    }

    btnCustomUrlNav.addEventListener("click", openUrlModal);
    cancelModalBtn.addEventListener("click", closeUrlModal);
    closeModalX.addEventListener("click", closeUrlModal);

    customUrlInput.addEventListener("input", syncCopyButtonState);

    copyInputBtn?.addEventListener("click", async () => {
        const textToCopy = customUrlInput.value.trim();
        if (!textToCopy) return;

        let copied = false;
        try {
            await navigator.clipboard.writeText(textToCopy);
            copied = true;
        } catch {
            customUrlInput.select();
            try {
                copied = document.execCommand("copy");
            } catch {}
        }

        if (copied) {
            copyInputBtn.classList.add("is-copied");
            copyInputBtn.title = "Copiado";
            const icon = copyInputBtn.querySelector("i");
            if (icon) {
                icon.className = "fa-solid fa-check";
            }
            clearTimeout(copyResetTimer);
            copyResetTimer = setTimeout(resetCopyButtonState, 1500);
        }
    });

    clearInputBtn.addEventListener("click", () => {
        customUrlInput.value = "";
        syncCopyButtonState();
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
        currentStreamUrl = url.trim();
        const target = resolveStreamTarget(currentStreamUrl);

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
            if (/\.m3u8(\?|#|$)/i.test(currentStreamUrl) && window.Hls && window.Hls.isSupported()) {
                hlsInstance = new window.Hls();
                hlsInstance.loadSource(currentStreamUrl);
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
                        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                        allowfullscreen>
                    </iframe>
                </div>
            `;
            bindCloseStream();

            const iframe = streamContainer.querySelector("iframe");
            if (iframe) {
                iframe.dataset.playerMode = target.mode;
                iframe.src = target.src;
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

    // 4. AUTO-OCULTAR A LOS 3 SEGUNDOS DE INACTIVIDAD (REPRODUCTOR/EXTENSIÓN Y 365SCORES)
    function initScrollbarAutoHide() {
        const IDLE_MS = 3000;
        const targets = [
            viewerSection,
            streamContainer,
            resultadosPanel,
            resultadosPanel?.querySelector(".fixture-body"),
            resultadosPanel?.querySelector(".mobile-frame")
        ].filter(Boolean);

        const timers = new WeakMap();

        function bumpActivity(el) {
            if (!el) return;
            el.classList.add("is-scroll-active");
            const prev = timers.get(el);
            if (prev) clearTimeout(prev);
            const next = setTimeout(() => {
                if (!el.matches(":hover")) {
                    el.classList.remove("is-scroll-active");
                }
                if (el === streamContainer) {
                    requestAnimationFrame(syncPlayerViewport);
                }
            }, IDLE_MS);
            timers.set(el, next);
            if (el === streamContainer) {
                requestAnimationFrame(syncPlayerViewport);
            }
        }

        targets.forEach((el) => {
            el.addEventListener("pointermove", () => bumpActivity(el), { passive: true });
            el.addEventListener("pointerdown", () => bumpActivity(el), { passive: true });
            el.addEventListener("wheel", () => bumpActivity(el), { passive: true });
            el.addEventListener("scroll", () => bumpActivity(el), { passive: true });
            el.addEventListener("mouseleave", () => {
                const prev = timers.get(el);
                if (prev) clearTimeout(prev);
                const next = setTimeout(() => {
                    if (!el.matches(":hover")) {
                        el.classList.remove("is-scroll-active");
                    }
                    if (el === streamContainer) {
                        requestAnimationFrame(syncPlayerViewport);
                    }
                }, IDLE_MS);
                timers.set(el, next);
            });
        });

        window.addEventListener("blur", () => {
            const active = document.activeElement;
            if (active && active.tagName === "IFRAME") {
                const host = active.closest("#resultadosPanel") ? resultadosPanel : viewerSection;
                bumpActivity(host);
                bumpActivity(active.parentElement);
                if (active.closest("#streamContainer")) {
                    bumpActivity(streamContainer);
                }
            }
        });
    }

    initScrollbarAutoHide();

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
