// Register Emscripten's hooks BEFORE loading its generated script. Runtime and
// DOM readiness are independent; neither window.load nor export presence is a
// runtime-ready signal. Each page owns one Module and one UI setup.
(() => {
    // Keep reader intent in each page's existing running/paused state. Hiding a
    // tab suspends Emscripten's scheduler, not just the browser's display rAF.
    window.createWasmDemoLifecycle = ({ running, paused = () => false, startDisplay, stopDisplay }) => {
        let automaticStartCancelled = false;
        const canRender = () => !document.hidden && running();
        function sync() {
            const loop = window.MainLoop;
            if (document.hidden) {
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
        return {
            canRender, sync,
            cancelAutomaticStart() { automaticStartCancelled = true; },
            startAutomatically(start) { if (!automaticStartCancelled) start(); }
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
