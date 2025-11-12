export default {
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      // In dev, hit the FastAPI backend without CORS by proxying.
      '/ws':     { target: 'http://localhost:8000', ws: true, changeOrigin: true },
      '/health': { target: 'http://localhost:8000', changeOrigin: true }
    }
  }
};
