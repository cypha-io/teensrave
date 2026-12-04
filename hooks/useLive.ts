'use client';

import { useEffect, useState } from 'react';

/**
 * Live updates for staff screens. One WebSocket per tab to /api/live (Cloudflare Durable Object);
 * the server sends {topics} whenever data changes, and pages refetch what they show.
 *
 *   const version = useLiveVersion(['ticket-sales']);
 *   useEffect(() => { load(); }, [version]);
 */

type Listener = (topics: string[]) => void;

const listeners = new Set<Listener>();
let socket: WebSocket | null = null;
let retry = 0;
let pingTimer: ReturnType<typeof setInterval> | undefined;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;

async function connect() {
  if (socket || listeners.size === 0 || typeof window === 'undefined') return;
  try {
    const response = await fetch('/api/live/token', { cache: 'no-store' });
    if (!response.ok) return; // signed out, or live updates not available (e.g. `next dev`)
    const { token } = await response.json();
    if (socket || listeners.size === 0) return;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/api/live?t=${encodeURIComponent(token)}`);
    socket = ws;
    ws.onopen = () => {
      retry = 0;
      pingTimer = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send('ping'), 30_000);
    };
    ws.onmessage = (event) => {
      if (event.data === 'pong') return;
      try {
        const message = JSON.parse(event.data);
        if (message.type === 'changed' && Array.isArray(message.topics)) listeners.forEach((listener) => listener(message.topics));
      } catch {
        // ignore malformed messages
      }
    };
    ws.onclose = () => {
      clearInterval(pingTimer);
      if (socket === ws) socket = null;
      scheduleReconnect();
    };
  } catch {
    scheduleReconnect();
  }
}

function scheduleReconnect() {
  if (listeners.size === 0 || reconnectTimer) return;
  const delay = Math.min(30_000, 1_000 * 2 ** retry++);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = undefined;
    void connect();
  }, delay);
}

function subscribe(listener: Listener) {
  listeners.add(listener);
  void connect();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearTimeout(reconnectTimer);
      reconnectTimer = undefined;
      socket?.close();
      socket = null;
    }
  };
}

/** A number that goes up whenever any of `topics` changes on the server (debounced). */
export function useLiveVersion(topics: string[]) {
  const [version, setVersion] = useState(0);
  const key = topics.join('|');

  useEffect(() => {
    const wanted = new Set(key.split('|'));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribe((changed) => {
      if (!changed.some((topic) => wanted.has(topic))) return;
      clearTimeout(timer);
      // Several writes often land together (e.g. a POS batch); refetch once.
      timer = setTimeout(() => setVersion((v) => v + 1), 400);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [key]);

  return version;
}
