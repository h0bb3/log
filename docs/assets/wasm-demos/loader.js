// Register Emscripten's hooks BEFORE loading its generated script. Runtime and
// DOM readiness are independent; neither window.load nor export presence is a
// runtime-ready signal. Each page owns one Module and one UI setup.
(() => {
    // Keep reader intent in each page's existing running/paused state. Hiding a
    // tab suspends Emscripten's scheduler, not just the browser's display rAF.
    window.createWasmDemoLifecycle = ({ running, paused = () => false, pause, startDisplay, stopDisplay }) => {
        const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
        let motionBlocked = !!preference?.matches;
        let automaticStartCancelled = motionBlocked;
        let automaticStartInProgress = false;
        let manualPlayback = false;
        let ready = false;
        let failed = false;
        const status = document.getElementById('motionStatus');
        const message = document.getElementById('motionMessage');
        const start = document.getElementById('motionStartBtn');
        // All four demos use a fixed full-screen canvas. Keep the ready state
        // above it and directly actionable, including Fireworks' closed menu.
        const style = document.createElement('style');
        style.textContent = `
            #motionStatus { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); z-index: 1100; width: min(28rem, calc(100vw - 2rem)); max-height: calc(100dvh - 2rem); overflow: auto; box-sizing: border-box; padding: 1rem; border: 1px solid #666; border-radius: 10px; background: #181818; color: #fff; font: 1rem/1.5 Arial, sans-serif; text-align: center; }
            #motionStatus[hidden] { display: none; }
            #motionMessage { margin: 0 0 .75rem; }
            #motionStartBtn { min-width: 6rem; min-height: 44px; margin: 0; padding: .5rem 1rem; border: 1px solid #aaa; border-radius: 5px; background: #eee; color: #111; font: inherit; cursor: pointer; }
            #motionStartBtn:disabled { opacity: .5; cursor: default; }
            #motionStartBtn:focus-visible { outline: 3px solid #78c9ff; outline-offset: 3px; }
        `;
        document.head.append(style);
        function updateStatus() {
            if (!status) return;
            status.hidden = failed || !motionBlocked;
            message.textContent = !ready ? (preference?.matches ? 'Reduced motion is on. Loading demo…' : 'Loading demo. Animation will wait for Start.') :
                preference?.matches ? 'Reduced motion is on. Press Start to play.' :
                'Animation is waiting. Press Start to play.';
            start.disabled = !ready || document.getElementById('startBtn').disabled;
        }
        start?.addEventListener('click', () => {
            const control = document.getElementById('startBtn');
            if (!control.disabled) control.click();
            if (status.hidden) {
                const canvas = document.getElementById('canvas');
                canvas.tabIndex = -1;
                canvas.focus({ preventScroll: true });
            }
        });
        const canRender = () => !document.hidden && !motionBlocked && running();
        function sync() {
            updateStatus();
            const loop = window.MainLoop;
            if (document.hidden || motionBlocked) {
                stopDisplay();
                if (loop?.func && loop.scheduler) loop.pause();
                return;
            }
            if (running()) {
                if (!paused() && loop?.func && !loop.scheduler) loop.resume();
                startDisplay();
            } else {
                stopDisplay();
            }
        }
        document.addEventListener('visibilitychange', sync);
        window.addEventListener('wasm-demo-ready', () => { ready = true; sync(); });
        window.addEventListener('wasm-demo-error', () => { failed = true; updateStatus(); });
        function motionChanged() {
            if (preference.matches && !manualPlayback) {
                // Latch the stop: turning the preference off, becoming visible
                // or completing a delayed runtime must never restart it.
                automaticStartCancelled = true;
                motionBlocked = true;
                if (running() && !paused()) pause?.();
            }
            sync();
        }
        if (preference?.addEventListener) preference.addEventListener('change', motionChanged);
        else preference?.addListener?.(motionChanged);
        updateStatus();
        return {
            canRender, sync,
            cancelAutomaticStart() {
                automaticStartCancelled = true;
                manualPlayback = false;
                if (preference?.matches) motionBlocked = true;
                updateStatus();
            },
            manualStart() {
                if (automaticStartInProgress) return;
                automaticStartCancelled = true;
                manualPlayback = true;
                motionBlocked = false;
                updateStatus();
            },
            startAutomatically(startDemo) {
                if (automaticStartCancelled || preference?.matches) return;
                automaticStartInProgress = true;
                try { startDemo(); } finally { automaticStartInProgress = false; }
            }
        };
    };

    let started = false;
    window.startWasmDemo = ({ script, binary, setup }) => {
        if (started) return;
        started = true;

        const status = document.getElementById('loadStatus');
        const message = document.getElementById('loadMessage');
        const retry = document.getElementById('retryBtn');
        const controls = [...document.querySelectorAll('button:not(#retryBtn)')]
            .map(button => [button, button.disabled]);
        controls.forEach(([button]) => { button.disabled = true; });
        const controller = new AbortController();
        let domReady = document.readyState !== 'loading';
        let runtimeReady = false;
        let initialized = false;
        let failed = false;

        function fail(detail) {
            if (failed) return;
            failed = true;
            clearTimeout(timeout);
            controller.abort();
            controls.forEach(([button]) => { button.disabled = true; });
            status.hidden = false;
            status.dataset.state = 'error';
            message.textContent = `${detail} Check your connection and retry.`;
            retry.hidden = false;
            window.dispatchEvent(new Event('wasm-demo-error'));
        }

        function initialize() {
            if (!domReady || !runtimeReady || initialized || failed) return;
            initialized = true;
            clearTimeout(timeout);
            controls.forEach(([button, disabled]) => { button.disabled = disabled; });
            try {
                setup();
                status.dataset.state = 'ready';
                status.hidden = true;
                window.dispatchEvent(new Event('wasm-demo-ready'));
            } catch (error) {
                fail(`Could not start the demo: ${error.message || error}.`);
            }
        }

        const timeout = setTimeout(() => fail('The demo took too long to load.'), 30_000);
        if (!domReady) {
            document.addEventListener('DOMContentLoaded', () => {
                domReady = true;
                initialize();
            }, { once: true });
        }

        window.Module = {
            onRuntimeInitialized() {
                runtimeReady = true;
                initialize();
            },
            onAbort() { fail('The demo runtime could not start.'); },
            // Handle network/compile errors here rather than letting the generated
            // loader abort with an unhandled promise rejection. A failed runtime
            // stays stopped; Retry reloads the page with a fresh Module.
            instantiateWasm(imports, receiveInstance) {
                if (failed) return {};
                (async () => {
                    try {
                        const response = await fetch(binary, { signal: controller.signal });
                        if (!response.ok) throw new Error(`HTTP ${response.status}`);
                        const bytes = await response.arrayBuffer();
                        const result = await WebAssembly.instantiate(bytes, imports);
                        if (!failed) receiveInstance(result.instance, result.module);
                    } catch (error) {
                        fail(`Could not load ${binary}: ${error.message || error}.`);
                    }
                })();
                return {};
            }
        };
        const runtime = document.createElement('script');
        runtime.src = script;
        runtime.onerror = () => fail(`Could not load ${script}.`);
        document.head.append(runtime);
    };
})();
