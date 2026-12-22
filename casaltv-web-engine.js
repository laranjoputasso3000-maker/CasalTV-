/*
 * CasalTV Web Engine
 * Motor independente da interface.
 *
 * Recursos:
 * - Armazenamento local via IndexedDB (fallback para memória).
 * - Integração opcional com Supabase JS v2.
 * - Player HTML5 para MP4 e HLS (HLS.js quando necessário).
 * - Preferências, lista, histórico e progresso.
 *
 * Importação:
 *   <script src="https://cdn.jsdelivr.net/npm/hls.js@latest"></script>
 *   <script src="./casaltv-web-engine.js"></script>
 *
 * Exemplo:
 *   const engine = new CasalTVEngine();
 *   await engine.init();
 *   await engine.savePreference("audioLanguage", "pt-BR");
 *   const player = engine.createPlayer(videoElement);
 *   await player.load("https://exemplo.com/video.m3u8");
 */

(function (root) {
  "use strict";

  const DB_NAME = "casaltv-web-engine";
  const DB_VERSION = 1;
  const STORE_NAMES = ["preferences", "watchlist", "history"];

  class CasalTVEngine {
    constructor(options = {}) {
      this.options = options;
      this.db = null;
      this.memory = Object.fromEntries(STORE_NAMES.map(name => [name, new Map()]));
      this.supabase = options.supabase || null;
      this.userId = options.userId || null;
      this.ready = false;
    }

    async init() {
      if (this.ready) return this;
      if (typeof indexedDB !== "undefined") {
        this.db = await this._openDatabase().catch(() => null);
      }
      this.ready = true;
      return this;
    }

    _openDatabase() {
      return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          for (const name of STORE_NAMES) {
            if (!db.objectStoreNames.contains(name)) {
              db.createObjectStore(name, { keyPath: "key" });
            }
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    }

    _store(name, mode = "readonly") {
      if (!this.db) return null;
      return this.db.transaction(name, mode).objectStore(name);
    }

    async _get(store, key) {
      if (!this.db) return this.memory[store].get(key) ?? null;
      return new Promise((resolve, reject) => {
        const req = this._store(store).get(key);
        req.onsuccess = () => resolve(req.result ? req.result.value : null);
        req.onerror = () => reject(req.error);
      });
    }

    async _put(store, key, value) {
      if (!this.db) {
        this.memory[store].set(key, value);
        return value;
      }
      return new Promise((resolve, reject) => {
        const req = this._store(store, "readwrite").put({ key, value });
        req.onsuccess = () => resolve(value);
        req.onerror = () => reject(req.error);
      });
    }

    async _delete(store, key) {
      if (!this.db) return this.memory[store].delete(key);
      return new Promise((resolve, reject) => {
        const req = this._store(store, "readwrite").delete(key);
        req.onsuccess = () => resolve(true);
        req.onerror = () => reject(req.error);
      });
    }

    async _all(store) {
      if (!this.db) return Array.from(this.memory[store].values());
      return new Promise((resolve, reject) => {
        const req = this._store(store).getAll();
        req.onsuccess = () => resolve((req.result || []).map(row => row.value));
        req.onerror = () => reject(req.error);
      });
    }

    async savePreference(key, value) {
      await this.init();
      await this._put("preferences", key, value);
      if (this.supabase && this.userId) {
        await this._syncPreference(key, value).catch(() => {});
      }
      return value;
    }

    async getPreference(key, fallback = null) {
      await this.init();
      const value = await this._get("preferences", key);
      return value === null ? fallback : value;
    }

    async getPreferences() {
      await this.init();
      const rows = await this._all("preferences");
      return Object.fromEntries(rows.map((row, i) => [row.key || String(i), row.value]));
    }

    async addToWatchlist(item) {
      if (!item || !item.id) throw new Error("O item precisa ter um id.");
      await this.init();
      const record = { ...item, addedAt: Date.now() };
      await this._put("watchlist", String(item.id), record);
      if (this.supabase && this.userId) {
        await this._syncWatchlist(record).catch(() => {});
      }
      return record;
    }

    async removeFromWatchlist(id) {
      await this.init();
      await this._delete("watchlist", String(id));
      if (this.supabase && this.userId) {
        await this.supabase.from("casaltv_watchlist")
          .delete().eq("user_id", this.userId).eq("item_id", String(id));
      }
    }

    async getWatchlist() {
      await this.init();
      return this._all("watchlist");
    }

    async recordProgress(item, progress = {}) {
      if (!item || !item.id) throw new Error("O item precisa ter um id.");
      await this.init();
      const previous = await this._get("history", String(item.id)) || {};
      const record = {
        ...previous,
        ...item,
        ...progress,
        id: String(item.id),
        updatedAt: Date.now()
      };
      await this._put("history", record.id, record);
      if (this.supabase && this.userId) {
        await this._syncHistory(record).catch(() => {});
      }
      return record;
    }

    async getHistory(limit = 100) {
      await this.init();
      const rows = await this._all("history");
      return rows.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, limit);
    }

    async clearHistory() {
      await this.init();
      for (const item of await this._all("history")) {
        await this._delete("history", String(item.id));
      }
    }

    async _syncPreference(key, value) {
      return this.supabase.from("casaltv_preferences").upsert({
        user_id: this.userId, preference_key: key, preference_value: value
      }, { onConflict: "user_id,preference_key" });
    }

    async _syncWatchlist(item) {
      return this.supabase.from("casaltv_watchlist").upsert({
        user_id: this.userId, item_id: String(item.id),
        item_data: item, updated_at: new Date().toISOString()
      }, { onConflict: "user_id,item_id" });
    }

    async _syncHistory(item) {
      return this.supabase.from("casaltv_playback_history").upsert({
        user_id: this.userId, item_id: String(item.id),
        item_data: item, progress_seconds: Number(item.currentTime || 0),
        duration_seconds: Number(item.duration || 0),
        updated_at: new Date().toISOString()
      }, { onConflict: "user_id,item_id" });
    }

    configureSupabase(client, userId) {
      this.supabase = client || null;
      this.userId = userId || null;
      return this;
    }

    createPlayer(videoElement, options = {}) {
      if (!videoElement || typeof videoElement.play !== "function") {
        throw new Error("Informe um elemento HTMLVideoElement válido.");
      }
      return new CasalTVPlayer(videoElement, { ...this.options.player, ...options });
    }
  }

  class CasalTVPlayer {
    constructor(video, options = {}) {
      this.video = video;
      this.options = options;
      this.hls = null;
      this.currentSource = null;
      this._progressHandler = null;
    }

    async load(source, config = {}) {
      if (!source || typeof source !== "string") throw new Error("Fonte de vídeo inválida.");
      this.destroyHls();
      this.currentSource = source;

      const isHls = /\.m3u8($|\?)/i.test(source) ||
        String(config.type || "").toLowerCase() === "hls";

      if (isHls && window.Hls && window.Hls.isSupported()) {
        this.hls = new window.Hls({
          enableWorker: true,
          ...(this.options.hlsConfig || {}),
          ...(config.hlsConfig || {})
        });
        this.hls.loadSource(source);
        this.hls.attachMedia(this.video);
        return this;
      }

      if (isHls && this.video.canPlayType("application/vnd.apple.mpegurl")) {
        this.video.src = source;
        return this;
      }

      this.video.src = source;
      this.video.load();
      return this;
    }

    play() { return this.video.play(); }
    pause() { this.video.pause(); }
    seek(seconds) {
      this.video.currentTime = Math.max(0, Number(seconds) || 0);
    }
    setVolume(value) {
      this.video.volume = Math.min(1, Math.max(0, Number(value)));
    }
    setPlaybackRate(rate) {
      this.video.playbackRate = Math.max(0.25, Math.min(4, Number(rate) || 1));
    }

    getState() {
      return {
        currentTime: this.video.currentTime || 0,
        duration: Number.isFinite(this.video.duration) ? this.video.duration : 0,
        paused: this.video.paused,
        volume: this.video.volume,
        playbackRate: this.video.playbackRate,
        source: this.currentSource
      };
    }

    onProgress(callback, intervalMs = 5000) {
      this.offProgress();
      let last = 0;
      this._progressHandler = () => {
        const now = Date.now();
        if (now - last >= intervalMs) {
          last = now;
          callback(this.getState());
        }
      };
      this.video.addEventListener("timeupdate", this._progressHandler);
      return () => this.offProgress();
    }

    offProgress() {
      if (this._progressHandler) {
        this.video.removeEventListener("timeupdate", this._progressHandler);
        this._progressHandler = null;
      }
    }

    destroyHls() {
      if (this.hls) {
        this.hls.destroy();
        this.hls = null;
      }
    }

    destroy() {
      this.offProgress();
      this.destroyHls();
      this.video.pause();
      this.video.removeAttribute("src");
      this.video.load();
      this.currentSource = null;
    }
  }

  root.CasalTVEngine = CasalTVEngine;
  root.CasalTVPlayer = CasalTVPlayer;
})(typeof window !== "undefined" ? window : globalThis);
