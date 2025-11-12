import { WS_URL } from './config';

// Minimal WS wrapper. Binary up, JSON down.
export function openBackendSocket({ onOpen, onMessage, onClose, onError } = {}) {
    const url = WS_URL.startsWith('ws') ? WS_URL : (() => {
        const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
        return `${proto}//${location.host}${WS_URL.startsWith('/') ? '' : '/'}${WS_URL}`;
    })();

    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';

    ws.onopen = () => onOpen && onOpen();
    ws.onerror = (e) => onError && onError(e);
    ws.onclose = () => onClose && onClose();
    ws.onmessage = (ev) => {
        // Backend only sends JSON messages; guard parse anyway.
        try { onMessage && onMessage(JSON.parse(ev.data)); }
        catch { /* ignore */ }
    };
    return ws;
}
