import { useEffect, useRef, useState } from "react";

export default function App() {
    // UI / connection state
    const [status, setStatus] = useState("idle"); // idle | connecting | connected | error | mic-denied | stopped
    const [lastTranscript, setLastTranscript] = useState("");
    const wsUrl =
        import.meta.env.VITE_BACKEND_WS_URL?.trim() || "ws://localhost:8000/ws";

    // Target parameters (from backend/OpenAI)
    const paramsRef = useRef({
        hue: 210,
        saturation: 45,
        brightness: 70,
        rotationSpeed: 0.4, // radians/sec mapped to animation speed
    });

    // Smoothed live params used for rendering (eases toward paramsRef)
    const liveRef = useRef({ ...paramsRef.current });

    // Canvas + rendering
    const canvasRef = useRef(null);
    const offRef = useRef(null); // offscreen canvas
    const offCtxRef = useRef(null);
    const imgRef = useRef(null); // ImageData
    const animReqRef = useRef(0);
    const lastTickRef = useRef(0);
    const tRef = useRef(0); // time dimension for noise

    // Audio / WS
    const wsRef = useRef(null);
    const autoconnectRef = useRef(false);
    const recRef = useRef(null);
    const streamRef = useRef(null);
    const reconnectTimerRef = useRef(0);

    // ---------- Improved Perlin 3D (same base, kept intact) ----------
    const permRef = useRef(null);
    function initPerm() {
        if (permRef.current) return;
        const p = new Uint8Array(256);
        for (let i = 0; i < 256; i++) p[i] = i;
        for (let i = 255; i > 0; i--) {
            const j = (Math.random() * (i + 1)) | 0;
            const tmp = p[i];
            p[i] = p[j];
            p[j] = tmp;
        }
        const perm = new Uint8Array(512);
        for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
        permRef.current = perm;
    }
    function fade(t) {
        return t * t * t * (t * (t * 6 - 15) + 10);
    }
    function lerp(a, b, t) {
        return a + t * (b - a);
    }
    function grad(hash, x, y, z) {
        const h = hash & 15;
        const u = h < 8 ? x : y;
        const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
        return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
    }
    function noise3(x, y, z) {
        const perm = permRef.current;
        const X = Math.floor(x) & 255;
        const Y = Math.floor(y) & 255;
        const Z = Math.floor(z) & 255;
        x -= Math.floor(x);
        y -= Math.floor(y);
        z -= Math.floor(z);
        const u = fade(x),
            v = fade(y),
            w = fade(z);

        const A = perm[X] + Y;
        const AA = perm[A] + Z;
        const AB = perm[A + 1] + Z;
        const B = perm[X + 1] + Y;
        const BA = perm[B] + Z;
        const BB = perm[B + 1] + Z;

        const g1 = grad(perm[AA], x, y, z);
        const g2 = grad(perm[BA], x - 1, y, z);
        const g3 = grad(perm[AB], x, y - 1, z);
        const g4 = grad(perm[BB], x - 1, y - 1, z);
        const g5 = grad(perm[AA + 1], x, y, z - 1);
        const g6 = grad(perm[BA + 1], x - 1, y, z - 1);
        const g7 = grad(perm[AB + 1], x, y - 1, z - 1);
        const g8 = grad(perm[BB + 1], x - 1, y - 1, z - 1);

        const x1 = lerp(g1, g2, u);
        const x2 = lerp(g3, g4, u);
        const y1 = lerp(x1, x2, v);

        const x3 = lerp(g5, g6, u);
        const x4 = lerp(g7, g8, u);
        const y2 = lerp(x3, x4, v);

        // Map to [0..1]
        return (lerp(y1, y2, w) + 1) * 0.5;
    }

    function hslToRgb(h, s, l) {
        s /= 100;
        l /= 100;
        const c = (1 - Math.abs(2 * l - 1)) * s;
        const hp = ((h % 360) + 360) / 60;
        const x = c * (1 - Math.abs((hp % 2) - 1));
        let r = 0,
            g = 0,
            b = 0;
        if (hp >= 0 && hp < 1) {
            r = c;
            g = x;
        } else if (hp < 2) {
            r = x;
            g = c;
        } else if (hp < 3) {
            g = c;
            b = x;
        } else if (hp < 4) {
            g = x;
            b = c;
        } else if (hp < 5) {
            r = x;
            b = c;
        } else {
            r = c;
            b = x;
        }
        const m = l - c / 2;
        return [
            Math.round((r + m) * 255),
            Math.round((g + m) * 255),
            Math.round((b + m) * 255),
        ];
    }

    // Linear blend between two RGB triplets
    function mixRGB(a, b, t) {
        const it = 1 - t;
        return [
            Math.round(a[0] * it + b[0] * t),
            Math.round(a[1] * it + b[1] * t),
            Math.round(a[2] * it + b[2] * t),
        ];
    }


    function resizeCanvases() {
        const cnv = canvasRef.current;
        if (!cnv) return;
        const dpr = window.devicePixelRatio || 1;
        cnv.width = Math.floor(window.innerWidth * dpr);
        cnv.height = Math.floor(window.innerHeight * dpr);
        cnv.style.width = "100vw";
        cnv.style.height = "100vh";

        // Offscreen at adaptive low res for speed (same approach)
        const targetW = Math.max(160, Math.floor(window.innerWidth / 5));
        const targetH = Math.max(90, Math.floor(window.innerHeight / 5));

        offRef.current = document.createElement("canvas");
        offRef.current.width = targetW;
        offRef.current.height = targetH;
        offCtxRef.current = offRef.current.getContext("2d", {
            willReadFrequently: true,
        });
        imgRef.current = offCtxRef.current.createImageData(targetW, targetH);
    }

    function drawFrame(nowMs) {
        const cnv = canvasRef.current;
        const ctx = cnv.getContext("2d");
        const off = offRef.current;
        const offCtx = offCtxRef.current;
        const img = imgRef.current;
        if (!off || !offCtx || !img) return;

        // ~30 fps cap to keep CPU sane
        const last = lastTickRef.current || 0;
        if (nowMs - last < 33) {
            animReqRef.current = requestAnimationFrame(drawFrame);
            return;
        }
        lastTickRef.current = nowMs;

        // Smooth live params toward target each frame (gentle ease)
        {
            const k = 0.12; // easing factor
            const tgt = paramsRef.current;
            const cur = liveRef.current;
            cur.hue = cur.hue + (tgt.hue - cur.hue) * k;
            cur.saturation =
                cur.saturation + (tgt.saturation - cur.saturation) * k;
            cur.brightness = cur.brightness + (tgt.brightness - cur.brightness) * k;
            cur.rotationSpeed =
                cur.rotationSpeed + (tgt.rotationSpeed - cur.rotationSpeed) * k;
        }

        const { hue, saturation, brightness, rotationSpeed } = liveRef.current;


        tRef.current += 0.008 + rotationSpeed * 0.012;


        const nx = 0.022; // was 0.018
        const ny = 0.022;
        const nz = 1.0;

        const data = img.data;
        let idx = 0;
        const w = img.width;
        const h = img.height;

        // Two independent noise samples to drive palette mixing
        const t = tRef.current * nz;
        for (let y = 0; y < h; y++) {
            const yy = y * ny;
            for (let x = 0; x < w; x++) {
                const xx = x * nx;

                // primary & secondary noise channels
                const n = noise3(xx, yy, t); // 0..1
                const m = noise3(xx + 37.13, yy - 12.7, t + 5.31); // decorrelated 0..1

                // derive multiple hues around base to ensure ≥2 colors always
                const baseHue = (hue + (n - 0.5) * 60 + 360) % 360;
                const hueA = (baseHue - 22 + 360) % 360;
                const hueB = (baseHue + 38) % 360;
                const accentHue = (baseHue + 180 + (m - 0.5) * 40 + 360) % 360;

                // brightness & saturation modulation from noise
                const bri = Math.max(0, Math.min(100, brightness * (0.88 + 0.22 * n)));
                const sat = Math.max(
                    0,
                    Math.min(100, saturation * (0.85 + 0.25 * (m - 0.5)))
                );

                // compute two base colors and blend
                const cA = hslToRgb(hueA, sat, bri);
                const cB = hslToRgb(hueB, sat, bri);
                // main mix factor oscillates with m (so fields of color move/flow)
                const mixAB = 0.5 + 0.5 * Math.sin(m * Math.PI * 2.0);
                let rgb = mixRGB(cA, cB, mixAB);

                // add a small accent sprinkle: push a bit toward accent hue based on n&m
                const accentMix = Math.max(0, (n - 0.65) * (m - 0.4)) * 0.35; // capped small
                if (accentMix > 0) {
                    const cAcc = hslToRgb(accentHue, Math.min(100, sat + 10), bri);
                    rgb = mixRGB(rgb, cAcc, Math.min(0.35, accentMix));
                }

                data[idx++] = rgb[0];
                data[idx++] = rgb[1];
                data[idx++] = rgb[2];
                data[idx++] = 255;
            }
        }

        offCtx.putImageData(img, 0, 0);

        // Draw to screen scaled
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(off, 0, 0, cnv.width, cnv.height);

        animReqRef.current = requestAnimationFrame(drawFrame);
    }


    function connectWs() {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) return;

        setStatus("connecting");
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
            setStatus("connected");
            if (autoconnectRef.current) startRecorder();
        };

        ws.onmessage = (evt) => {
            let msg;
            try {
                msg = JSON.parse(evt.data);
            } catch {
                return;
            }
            if (msg.type === "status") return;
            if (msg.type === "transcript") {
                setLastTranscript(msg.text || "");
            }
            if (msg.type === "params" && msg.params) {
                const p = msg.params || {};
                paramsRef.current = {
                    hue: Number.isFinite(+p.hue) ? +p.hue : 210,
                    saturation: Number.isFinite(+p.saturation) ? +p.saturation : 45,
                    brightness: Number.isFinite(+p.brightness) ? +p.brightness : 70,
                    rotationSpeed: Number.isFinite(+p.rotationSpeed) ? +p.rotationSpeed : 0.4,
                };
            }
        };

        ws.onerror = () => {
            setStatus("error");
        };

        ws.onclose = () => {
            setStatus(autoconnectRef.current ? "connecting" : "stopped");
            stopRecorder();
            if (autoconnectRef.current) {
                clearTimeout(reconnectTimerRef.current);
                reconnectTimerRef.current = setTimeout(connectWs, 1200);
            }
        };
    }

    async function startRecorder() {
        try {
            if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
                connectWs();
                // recorder will start once WS opens
            }
            if (recRef.current) return;
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    channelCount: 1,
                    sampleRate: 48000,
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true,
                },
            });
            streamRef.current = stream;

            const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
                ? "audio/webm;codecs=opus"
                : "audio/webm";
            const rec = new MediaRecorder(stream, {
                mimeType: mime,
                audioBitsPerSecond: 128000,
            });
            recRef.current = rec;

            rec.ondataavailable = (e) => {
                if (e.data && e.data.size > 0 && wsRef.current?.readyState === WebSocket.OPEN) {
                    wsRef.current.send(e.data);
                }
            };
            rec.start(250); // ~4 chunks/s

            setStatus("connected");
        } catch {
            setStatus("mic-denied");
            autoconnectRef.current = false;
        }
    }

    function stopRecorder() {
        try {
            recRef.current?.stop();
        } catch {}
        recRef.current = null;

        try {
            streamRef.current?.getTracks().forEach((t) => t.stop());
        } catch {}
        streamRef.current = null;
    }

    // ---------- Controls ----------
    async function handleStart() {
        autoconnectRef.current = true;
        connectWs();
        if (wsRef.current?.readyState === WebSocket.OPEN) {
            await startRecorder();
        }
    }

    function handleStop() {
        autoconnectRef.current = false;
        stopRecorder();
        try {
            wsRef.current?.close();
        } catch {}
        setStatus("stopped");
    }

    // ---------- Lifecycle ----------
    useEffect(() => {
        initPerm();
        resizeCanvases();
        animReqRef.current = requestAnimationFrame(drawFrame);

        const onResize = () => resizeCanvases();
        window.addEventListener("resize", onResize);

        const onVis = () => {
            if (document.hidden) {
                cancelAnimationFrame(animReqRef.current);
            } else {
                animReqRef.current = requestAnimationFrame(drawFrame);
            }
        };
        document.addEventListener("visibilitychange", onVis);

        return () => {
            window.removeEventListener("resize", onResize);
            document.removeEventListener("visibilitychange", onVis);
            cancelAnimationFrame(animReqRef.current);
            handleStop();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // ---------- UI (unchanged layout/feel) ----------
    return (
        <div style={{ width: "100vw", height: "100vh", overflow: "hidden" }}>
            <canvas ref={canvasRef} style={{ display: "block", background: "#000" }} />

            {/* Control pill (same placement and look) */}
            <div
                style={{
                    position: "fixed",
                    left: 12,
                    bottom: 12,
                    padding: "10px 12px",
                    background: "rgba(0,0,0,0.55)",
                    color: "white",
                    fontFamily:
                        "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace",
                    fontSize: 12,
                    borderRadius: 10,
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    maxWidth: "80vw",
                }}
            >
                {status !== "connected" ? (
                    <button
                        onClick={handleStart}
                        style={{
                            border: "1px solid rgba(255,255,255,0.3)",
                            background: "transparent",
                            color: "white",
                            fontWeight: 700,
                            padding: "6px 10px",
                            borderRadius: 8,
                            cursor: "pointer",
                        }}
                    >
                        Start
                    </button>
                ) : (
                    <button
                        onClick={handleStop}
                        style={{
                            border: "1px solid rgba(255,255,255,0.3)",
                            background: "transparent",
                            color: "white",
                            fontWeight: 700,
                            padding: "6px 10px",
                            borderRadius: 8,
                            cursor: "pointer",
                        }}
                    >
                        Stop
                    </button>
                )}
                <span style={{ opacity: 0.85 }}>Status: {status}</span>
                <span
                    style={{
                        maxWidth: 520,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        opacity: 0.9,
                    }}
                    title={lastTranscript}
                >
          {lastTranscript}
        </span>
            </div>
        </div>
    );
}
