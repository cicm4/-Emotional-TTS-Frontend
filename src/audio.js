// Web Audio API meter + MediaRecorder (WebM/Opus) chunking
export async function startMic({ onChunk, onLevel }) {
    const stream = await navigator.mediaDevices.getUserMedia({
        audio: { noiseSuppression: true, echoCancellation: true, autoGainControl: true },
        video: false
    });

    const ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 48000 });
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(analyser);

    let meterRAF = 0;
    const buf = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) {
            const v = (buf[i] - 128) / 128;
            sum += v * v;
        }
        const rms = Math.sqrt(sum / buf.length);
        const pct = Math.min(100, Math.max(0, rms * 140));
        onLevel && onLevel(pct);
        meterRAF = requestAnimationFrame(tick);
    };
    meterRAF = requestAnimationFrame(tick);

    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';
    const rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 128000 });

    rec.ondataavailable = async (e) => {
        if (!e.data || e.data.size === 0) return;
        const ab = await e.data.arrayBuffer();
        onChunk && onChunk(ab);
    };

    rec.start(250); // 250ms chunks

    const stop = () => {
        try { rec.stop(); } catch { /* empty */ }
        try { cancelAnimationFrame(meterRAF); } catch { /* empty */ }
        try { stream.getTracks().forEach(t => t.stop()); } catch { /* empty */ }
        try { ctx.close(); } catch { /* empty */ }
    };

    return { stop };
}
