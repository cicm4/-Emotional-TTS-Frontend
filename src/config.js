// API base for axios; default '' = same-origin (works with Vite proxy in dev)
const DEFAULT_API = '';

// WS URL; default same-origin '/ws' with correct scheme
const DEFAULT_WS  = (() => {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${location.host}/ws`;
})();

export const API_BASE = import.meta.env.VITE_API_BASE || DEFAULT_API;
export const WS_URL   = import.meta.env.VITE_WS_URL   || DEFAULT_WS;

// Debug once to confirm correct wiring
// console.log('API_BASE', API_BASE, 'WS_URL', WS_URL);
