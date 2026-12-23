import React, {
  createContext,
  useContext,
  useState,
  useRef,
  useCallback,
  useEffect,
} from 'react';
import {
  DEFAULT_TTS_VOICE,
  DEFAULT_TTS_VOICES,
  STORAGE_VOICE_KEY,
  buildDateTimePayload,
  parseEsp32Message,
} from '../utils/esp32Messages';

const STORAGE_HOST_KEY = 'aura_esp32_host';
const LEGACY_IP_KEY = 'aura_esp32_ip';
const STORAGE_LAN_IP_KEY = 'aura_esp32_lan_ip';
const SETUP_HOTSPOT_IP = '192.168.4.1';
const MDNS_HOST = 'aura-s3.local';

const Esp32Context = createContext(null);

// Module-level socket ref survives React StrictMode remounts and tab switches
let globalWs = null;

function sanitizeHost(rawHost) {
  return String(rawHost || '')
    .trim()
    .replace(/^wss?:\/\//i, '')
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '');
}

// Redact Wi-Fi password before logging raw WebSocket frames
function redactPayloadForLog(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  if (payload.type === 'wifi_connect' && 'pass' in payload) {
    return { ...payload, pass: payload.pass ? '********' : '' };
  }
  return payload;
}

export function Esp32Provider({ children }) {
  const initialHost =
    localStorage.getItem(STORAGE_HOST_KEY) ||
    localStorage.getItem(LEGACY_IP_KEY) ||
    '';

  const [esp32Ip, setEsp32Ip] = useState(initialHost);
  const [connectedHost, setConnectedHost] = useState('');
  const [connectionState, setConnectionState] = useState('disconnected'); // 'disconnected' | 'connecting' | 'connected'
  const [esp32Status, setEsp32Status] = useState({
    state: 'idle',
    following: false,
    setupMode: false,
    ip: initialHost,
    streamUrl: '',
    battery: null,
    batteryV: null,
    voice: null,
    voices: DEFAULT_TTS_VOICES,
  });
  const [cameraFrame, setCameraFrame] = useState(null);
  const [chatMessages, setChatMessages] = useState([]);

  // Wi-Fi provisioning state
  const [wifiNetworks, setWifiNetworks] = useState([]);
  const [isScanningWifi, setIsScanningWifi] = useState(false);
  const [wifiScanError, setWifiScanError] = useState('');
  const [wifiFlow, setWifiFlow] = useState({
    phase: 'idle', // 'idle' | 'connecting' | 'rejoining' | 'connected' | 'failed'
    ssid: '',
    ip: '',
    message: '',
  });

  // Debug WebSocket logs (TX / RX / SYS)
  const [wsLogs, setWsLogs] = useState([]);

  // Selected TTS Voice (persisted in localStorage, confirmed from status.voice)
  const [ttsVoice, setTtsVoiceState] = useState(() => {
    const saved = localStorage.getItem(STORAGE_VOICE_KEY);
    return saved && saved.trim() ? saved.trim() : DEFAULT_TTS_VOICE;
  });
  const [voiceError, setVoiceError] = useState('');

  const manualDisconnectRef = useRef(false);
  const reconnectTimerRef = useRef(null);
  const scanTimeoutRef = useRef(null);
  const voiceConfirmTimerRef = useRef(null);
  const datetimeIntervalRef = useRef(null);
  const pendingVoiceRef = useRef(null);
  const commandQueueRef = useRef([]);
  const backoffMsRef = useRef(1000);
  const probeRunIdRef = useRef(0);
  const wifiFlowRef = useRef(wifiFlow);

  useEffect(() => {
    wifiFlowRef.current = wifiFlow;
  }, [wifiFlow]);

  const isConnected =
    connectionState === 'connected' && globalWs?.readyState === WebSocket.OPEN;

  const appendLog = useCallback((dir, text) => {
    const time = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    setWsLogs((prev) => [
      ...prev.slice(-59),
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, dir, time, text },
    ]);
  }, []);

  const clearWsLogs = useCallback(() => {
    setWsLogs([]);
  }, []);

  const clearScanTimer = useCallback(() => {
    if (scanTimeoutRef.current) {
      clearTimeout(scanTimeoutRef.current);
      scanTimeoutRef.current = null;
    }
  }, []);

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const clearVoiceConfirmTimer = useCallback(() => {
    if (voiceConfirmTimerRef.current) {
      clearTimeout(voiceConfirmTimerRef.current);
      voiceConfirmTimerRef.current = null;
    }
  }, []);

  const clearDatetimeInterval = useCallback(() => {
    if (datetimeIntervalRef.current) {
      clearInterval(datetimeIntervalRef.current);
      datetimeIntervalRef.current = null;
    }
  }, []);

  const cleanupGlobalSocket = useCallback(() => {
    if (globalWs) {
      globalWs.onopen = null;
      globalWs.onmessage = null;
      globalWs.onclose = null;
      globalWs.onerror = null;
      try {
        globalWs.close();
      } catch {
        // Ignore close errors
      }
      globalWs = null;
    }
  }, []);

  // Save incoming ESP32-S3 transcript directly to SQLite and append to chat view
  const persistTranscriptToSqlite = useCallback(async ({ role, text, timestamp }) => {
    const sender = role?.toLowerCase() === 'user' ? 'user' : 'aura';
    const message = String(text || '').trim();
    if (!message) return;

    const msgTimestamp =
      timestamp ||
      new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    try {
      const res = await fetch('/api/chat-history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sender,
          message,
          timestamp: msgTimestamp,
        }),
      });

      if (res.ok) {
        const saved = await res.json();
        setChatMessages((prev) => {
          if (prev.some((m) => m.id === saved.id)) return prev;
          return [...prev, saved];
        });
        return;
      }
    } catch (err) {
      console.error('Failed to persist ESP32 transcript to SQLite:', err);
    }

    setChatMessages((prev) => [
      ...prev,
      {
        id: Date.now(),
        sender,
        message,
        timestamp: msgTimestamp,
      },
    ]);
  }, []);

  const enqueueCommand = useCallback((payload) => {
    if (!payload || typeof payload !== 'object' || typeof payload.type !== 'string') return;

    // Never queue directional drive pulses while disconnected
    if (payload.type === 'move' && payload.dir !== 'S') return;

    const getQueueKey = (item) => {
      if (
        item.type === 'datetime' ||
        item.type === 'set_voice' ||
        item.type === 'oled_mood' ||
        item.type === 'oled_text' ||
        item.type === 'timer' ||
        item.type === 'follow' ||
        item.type === 'cam_stream' ||
        item.type === 'move'
      ) {
        return item.type;
      }
      return null;
    };

    const key = getQueueKey(payload);
    const nextQueue = key
      ? commandQueueRef.current.filter((item) => getQueueKey(item) !== key)
      : [...commandQueueRef.current];

    nextQueue.push(payload);
    if (nextQueue.length > 10) {
      nextQueue.shift();
    }
    commandQueueRef.current = nextQueue;
  }, []);

  const sendCommand = useCallback(
    (payload) => {
      if (globalWs && globalWs.readyState === WebSocket.OPEN) {
        const raw = JSON.stringify(payload);
        globalWs.send(raw);
        appendLog('TX', JSON.stringify(redactPayloadForLog(payload)));
        return true;
      }
      enqueueCommand(payload);
      return false;
    },
    [appendLog, enqueueCommand]
  );

  const syncDateTime = useCallback(() => {
    return sendCommand(buildDateTimePayload());
  }, [sendCommand]);

  const scanWifi = useCallback(
    (refresh = false) => {
      if (!globalWs || globalWs.readyState !== WebSocket.OPEN) {
        setWifiScanError('Not connected to Aura.');
        return false;
      }
      clearScanTimer();
      setIsScanningWifi(true);
      setWifiScanError('');

      const sent = sendCommand({ type: 'wifi_scan', refresh: Boolean(refresh) });
      if (!sent) {
        setIsScanningWifi(false);
        setWifiScanError('Failed to send wifi_scan.');
        return false;
      }

      scanTimeoutRef.current = setTimeout(() => {
        setIsScanningWifi(false);
        setWifiScanError(
          'Wi-Fi scan timed out after 12 s. Check the robot and try Refresh.'
        );
      }, 12000);
      return true;
    },
    [clearScanTimer, sendCommand]
  );

  const connectWifiNetwork = useCallback(
    (ssid, pass = '') => {
      const cleanSsid = String(ssid || '').trim();
      if (!cleanSsid) return false;
      setWifiFlow({
        phase: 'connecting',
        ssid: cleanSsid,
        ip: '',
        message: `Connecting to ${cleanSsid}... (up to 20 s)`,
      });
      return sendCommand({ type: 'wifi_connect', ssid: cleanSsid, pass: String(pass || '') });
    },
    [sendCommand]
  );

  const refreshChatHistory = useCallback(async () => {
    try {
      const res = await fetch('/api/chat-history');
      if (res.ok) {
        const data = await res.json();
        setChatMessages(data);
        return data;
      }
    } catch (err) {
      console.error('Failed to fetch chat history from SQLite:', err);
    }
    return [];
  }, []);

  // Forward declarations via refs so mutually recursive reconnect/probe callbacks stay clean
  const startCandidateDiscoveryRef = useRef(null);
  const startPostJoinRecoveryRef = useRef(null);

  // Attach listeners once a socket connects cleanly
  const bindActiveSocket = useCallback(
    (socket, host) => {
      globalWs = socket;
      backoffMsRef.current = 1000;

      localStorage.setItem(STORAGE_HOST_KEY, host);
      localStorage.setItem(LEGACY_IP_KEY, host);
      if (host !== SETUP_HOTSPOT_IP && host !== MDNS_HOST) {
        localStorage.setItem(STORAGE_LAN_IP_KEY, host);
      }

      setEsp32Ip(host);
      setConnectedHost(host);
      setConnectionState('connected');
      setEsp32Status((prev) => ({
        ...prev,
        ip: prev.ip || host,
      }));
      appendLog('SYS', `Connected to ws://${host}:81`);

      // If we were waiting for Aura to join a router network, mark connected!
      if (
        (wifiFlowRef.current.phase === 'rejoining' ||
          wifiFlowRef.current.phase === 'connecting') &&
        host !== SETUP_HOTSPOT_IP
      ) {
        setWifiFlow((prev) => ({
          phase: 'connected',
          ssid: prev.ssid,
          ip: host,
          message: `Found Aura on ${host}!`,
        }));
      }

      // Immediately request cached/current Wi-Fi list on connect
      scanWifi(false);

      // Sync phone's local date & time to ESP32-S3 OLED on connect and every 60s
      syncDateTime();
      clearDatetimeInterval();
      datetimeIntervalRef.current = setInterval(() => {
        if (globalWs && globalWs.readyState === WebSocket.OPEN) {
          syncDateTime();
        }
      }, 60000);

      // Re-apply saved TTS voice after device connects/reconnects
      const savedVoice = localStorage.getItem(STORAGE_VOICE_KEY);
      if (savedVoice && savedVoice.trim()) {
        sendCommand({ type: 'set_voice', voice: savedVoice.trim() });
      }

      // Flush any safely queued state commands accumulated during brief disconnect
      if (commandQueueRef.current.length > 0) {
        const queued = commandQueueRef.current.filter(
          (item) => item.type !== 'datetime' && item.type !== 'set_voice'
        );
        commandQueueRef.current = [];
        queued.forEach((item) => sendCommand(item));
      }

      socket.onmessage = (event) => {
        if (globalWs !== socket) return;

        // Ignore non-string / binary frames safely
        if (typeof event.data !== 'string') {
          appendLog('RX', '[Non-text WebSocket frame ignored]');
          return;
        }

        appendLog('RX', event.data);

        const parsed = parseEsp32Message(event.data);
        if (!parsed) {
          console.warn('Ignored non-JSON WebSocket message:', event.data);
          return;
        }

        if (parsed.kind === 'ignored') return;

        // 1. Device Status (state, following, setupMode, ip, streamUrl, battery, voice, voices)
        if (parsed.kind === 'status') {
          const reportedIp = sanitizeHost(parsed.ip) || host;
          if (reportedIp) {
            localStorage.setItem(STORAGE_HOST_KEY, reportedIp);
            localStorage.setItem(LEGACY_IP_KEY, reportedIp);
            if (reportedIp !== SETUP_HOTSPOT_IP) {
              localStorage.setItem(STORAGE_LAN_IP_KEY, reportedIp);
            }
            setEsp32Ip(reportedIp);
          }

          setConnectionState('connected');
          setEsp32Status((prev) => ({
            state: parsed.state,
            following: parsed.following,
            setupMode: parsed.setupMode,
            ip: reportedIp,
            streamUrl:
              parsed.streamUrl ||
              (reportedIp ? `http://${reportedIp}:82/stream` : ''),
            battery: parsed.battery !== null ? parsed.battery : prev.battery,
            batteryV: parsed.batteryV !== null ? parsed.batteryV : prev.batteryV,
            voice: parsed.voice ?? prev.voice,
            voices: parsed.voices || prev.voices || DEFAULT_TTS_VOICES,
          }));

          if (parsed.voice) {
            setTtsVoiceState(parsed.voice);
            if (pendingVoiceRef.current === parsed.voice) {
              clearVoiceConfirmTimer();
              pendingVoiceRef.current = null;
              setVoiceError('');
            }
          }
          return;
        }

        // 1b. Battery Update (sent every ~10 seconds)
        if (parsed.kind === 'battery') {
          setEsp32Status((prev) => ({
            ...prev,
            battery: parsed.percent !== null ? parsed.percent : prev.battery,
            batteryV: parsed.volts !== null ? parsed.volts : prev.batteryV,
          }));
          return;
        }

        // 1c. Live Battery Status (sent every 5 seconds with percent & voltage)
        if (parsed.kind === 'battery_status') {
          setEsp32Status((prev) => ({
            ...prev,
            battery: parsed.disconnectedGauge
              ? null
              : parsed.percent !== null
              ? parsed.percent
              : prev.battery,
            batteryV: parsed.disconnectedGauge
              ? null
              : parsed.volts !== null
              ? parsed.volts
              : prev.batteryV,
          }));
          return;
        }

        // 2. Wi-Fi Scan Results
        if (parsed.kind === 'wifi_list') {
          clearScanTimer();
          setIsScanningWifi(false);
          setWifiScanError('');
          const sorted = [...parsed.networks].sort((a, b) => (b.rssi ?? -100) - (a.rssi ?? -100));
          setWifiNetworks(sorted);
          return;
        }

        // 3. Wi-Fi Provisioning State Broadcast
        if (parsed.kind === 'wifi') {
          const wfState = parsed.state;
          const ssid = parsed.ssid || wifiFlowRef.current.ssid || '';

          if (wfState === 'connecting') {
            setWifiFlow({
              phase: 'connecting',
              ssid,
              ip: '',
              message: `Connecting to ${ssid}... (up to 20 s)`,
            });
            return;
          }

          if (wfState === 'failed') {
            setWifiFlow({
              phase: 'failed',
              ssid,
              ip: '',
              message: "Couldn't connect - check the password",
            });
            return;
          }

          if (wfState === 'connected') {
            const newIp = sanitizeHost(parsed.ip);
            if (newIp) {
              localStorage.setItem(STORAGE_HOST_KEY, newIp);
              localStorage.setItem(LEGACY_IP_KEY, newIp);
              localStorage.setItem(STORAGE_LAN_IP_KEY, newIp);
              setEsp32Ip(newIp);
            }
            setWifiFlow({
              phase: 'connected',
              ssid,
              ip: newIp || '',
              message: newIp
                ? `Connected! Robot IP is ${newIp}. Rejoin your normal Wi-Fi so the app can reconnect.`
                : `Connected to ${ssid}! Rejoin your normal Wi-Fi.`,
            });

            // If we were on the setup hotspot, prepare automatic reconnect to the new LAN IP / mDNS
            if (host === SETUP_HOTSPOT_IP && newIp) {
              setTimeout(() => {
                startPostJoinRecoveryRef.current?.(ssid, newIp);
              }, 1200);
            }
            return;
          }
        }

        // 4. Wake word fired on ESP32-S3 -> S3 handles recording & AI itself
        if (parsed.kind === 'wake') {
          setEsp32Status((prev) => ({ ...prev, state: 'listening' }));
          return;
        }

        // 5. Optional WS frame fallback
        if (parsed.kind === 'frame' && parsed.image) {
          const imgSrc = parsed.image.startsWith('data:')
            ? parsed.image
            : `data:image/jpeg;base64,${parsed.image}`;
          setCameraFrame(imgSrc);
          return;
        }

        // 6. Transcript from ESP32-S3 -> save immediately to SQLite
        if (parsed.kind === 'transcript' && parsed.text) {
          persistTranscriptToSqlite({
            role: parsed.role,
            text: parsed.text,
            timestamp: parsed.timestamp,
          });
        }
      };

      socket.onclose = () => {
        if (globalWs !== socket) return;
        globalWs = null;
        clearScanTimer();
        clearVoiceConfirmTimer();
        clearDatetimeInterval();
        pendingVoiceRef.current = null;
        setIsScanningWifi(false);
        setConnectionState('disconnected');
        setConnectedHost('');
        setEsp32Status((prev) => ({
          ...prev,
          state: 'idle',
          following: false,
          battery: null,
          batteryV: null,
          voice: null,
        }));
        appendLog('SYS', `Socket closed (${host})`);

        if (manualDisconnectRef.current) return;

        // CRITICAL EDGE CASE: socket dropped while ESP32 was joining the router
        if (wifiFlowRef.current.phase === 'connecting') {
          const targetSsid = wifiFlowRef.current.ssid || 'your Wi-Fi';
          setWifiFlow({
            phase: 'rejoining',
            ssid: targetSsid,
            ip: '',
            message: `Aura is probably joining ${targetSsid}. Reconnect your laptop to ${targetSsid} and I'll find it automatically.`,
          });
          startPostJoinRecoveryRef.current?.(targetSsid);
          return;
        }

        // Exponential backoff reconnect: 1s, 2s, 4s, max 10s
        const delay = backoffMsRef.current;
        backoffMsRef.current = Math.min(10000, delay * 2);
        reconnectTimerRef.current = setTimeout(() => {
          startCandidateDiscoveryRef.current?.();
        }, delay);
      };

      socket.onerror = () => {
        // Error triggers onclose; avoid noisy duplicate state changes here
      };
    },
    [
      appendLog,
      clearDatetimeInterval,
      clearScanTimer,
      clearVoiceConfirmTimer,
      persistTranscriptToSqlite,
      scanWifi,
      sendCommand,
      syncDateTime,
    ]
  );

  // Try connecting to a single host with a timeout; cleans up socket cleanly on failure
  const attemptWsHost = useCallback((host, timeoutMs = 2500) => {
    return new Promise((resolve) => {
      let settled = false;
      let socket;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        if (socket) {
          socket.onopen = null;
          socket.onclose = null;
          socket.onerror = null;
          try {
            socket.close();
          } catch {
            // ignore
          }
        }
        resolve(null);
      }, timeoutMs);

      try {
        socket = new WebSocket(`ws://${host}:81`);
        socket.onopen = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(socket);
        };
        socket.onerror = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          socket.onopen = null;
          socket.onclose = null;
          socket.onerror = null;
          try {
            socket.close();
          } catch {
            // ignore
          }
          resolve(null);
        };
        socket.onclose = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(null);
        };
      } catch {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(null);
        }
      }
    });
  }, []);

  // Post-provisioning recovery: poll aura-s3.local & last known LAN IP every 3s (2s timeout each)
  const startPostJoinRecovery = useCallback(
    async (ssid, explicitIp = '') => {
      const runId = ++probeRunIdRef.current;
      clearReconnectTimer();
      cleanupGlobalSocket();
      setConnectionState('connecting');
      setConnectedHost('');

      const candidates = Array.from(
        new Set(
          [
            explicitIp,
            MDNS_HOST,
            localStorage.getItem(STORAGE_LAN_IP_KEY) || '',
            localStorage.getItem(STORAGE_HOST_KEY) || '',
          ]
            .map(sanitizeHost)
            .filter((h) => h && h !== SETUP_HOTSPOT_IP)
        )
      );

      appendLog(
        'SYS',
        `Post-join recovery polling every 3 s for ${ssid}: [${candidates.join(', ')}]`
      );

      for (const host of candidates) {
        if (probeRunIdRef.current !== runId || manualDisconnectRef.current) return;
        const sock = await attemptWsHost(host, 2000);
        if (probeRunIdRef.current !== runId || manualDisconnectRef.current) {
          sock?.close();
          return;
        }
        if (sock) {
          bindActiveSocket(sock, host);
          return;
        }
      }

      if (probeRunIdRef.current === runId && !manualDisconnectRef.current) {
        setConnectionState('disconnected');
        reconnectTimerRef.current = setTimeout(() => {
          startPostJoinRecoveryRef.current?.(ssid, explicitIp);
        }, 3000);
      }
    },
    [appendLog, attemptWsHost, bindActiveSocket, cleanupGlobalSocket, clearReconnectTimer]
  );

  // Ordered candidate host discovery: [lastSavedHost, aura-s3.local, 192.168.4.1]
  const startCandidateDiscovery = useCallback(async () => {
    if (manualDisconnectRef.current) return;
    if (globalWs && globalWs.readyState === WebSocket.OPEN) return;

    const runId = ++probeRunIdRef.current;
    clearReconnectTimer();
    cleanupGlobalSocket();
    setConnectionState('connecting');

    const lastSaved = sanitizeHost(
      localStorage.getItem(STORAGE_HOST_KEY) || localStorage.getItem(LEGACY_IP_KEY)
    );
    const candidates = Array.from(
      new Set([lastSaved, MDNS_HOST, SETUP_HOTSPOT_IP].filter(Boolean))
    );

    appendLog('SYS', `Probing candidate hosts: [${candidates.join(', ')}]`);

    for (const host of candidates) {
      if (probeRunIdRef.current !== runId || manualDisconnectRef.current) return;
      const sock = await attemptWsHost(host, 2500);
      if (probeRunIdRef.current !== runId || manualDisconnectRef.current) {
        sock?.close();
        return;
      }
      if (sock) {
        bindActiveSocket(sock, host);
        return;
      }
    }

    if (probeRunIdRef.current === runId && !manualDisconnectRef.current) {
      setConnectionState('disconnected');
      setConnectedHost('');
      const delay = backoffMsRef.current;
      backoffMsRef.current = Math.min(10000, delay * 2);
      appendLog('SYS', `All hosts unreachable. Retrying in ${delay / 1000}s...`);
      reconnectTimerRef.current = setTimeout(() => {
        startCandidateDiscoveryRef.current?.();
      }, delay);
    }
  }, [appendLog, attemptWsHost, bindActiveSocket, cleanupGlobalSocket, clearReconnectTimer]);

  useEffect(() => {
    startCandidateDiscoveryRef.current = startCandidateDiscovery;
  }, [startCandidateDiscovery]);

  useEffect(() => {
    startPostJoinRecoveryRef.current = startPostJoinRecovery;
  }, [startPostJoinRecovery]);

  // Manual IP connect (cancels auto-probe and connects directly to ws://<host>:81)
  const connect = useCallback(
    async (rawHost) => {
      const cleanHost = sanitizeHost(rawHost);
      if (!cleanHost) return false;

      const runId = ++probeRunIdRef.current;
      manualDisconnectRef.current = false;
      backoffMsRef.current = 1000;
      clearReconnectTimer();
      cleanupGlobalSocket();

      localStorage.setItem(STORAGE_HOST_KEY, cleanHost);
      localStorage.setItem(LEGACY_IP_KEY, cleanHost);
      setEsp32Ip(cleanHost);
      setConnectionState('connecting');
      appendLog('SYS', `Manual connect to ws://${cleanHost}:81...`);

      const sock = await attemptWsHost(cleanHost, 3500);
      if (probeRunIdRef.current !== runId) {
        sock?.close();
        return false;
      }

      if (sock) {
        bindActiveSocket(sock, cleanHost);
        return true;
      }

      setConnectionState('disconnected');
      setConnectedHost('');
      appendLog('SYS', `Manual connect to ${cleanHost} failed. Resuming discovery.`);

      // Resume exponential backoff discovery
      reconnectTimerRef.current = setTimeout(() => {
        startCandidateDiscoveryRef.current?.();
      }, 2000);
      return false;
    },
    [appendLog, attemptWsHost, bindActiveSocket, cleanupGlobalSocket, clearReconnectTimer]
  );

  const disconnect = useCallback(() => {
    probeRunIdRef.current++;
    manualDisconnectRef.current = true;
    clearReconnectTimer();
    clearScanTimer();
    clearVoiceConfirmTimer();
    clearDatetimeInterval();
    pendingVoiceRef.current = null;
    commandQueueRef.current = [];
    cleanupGlobalSocket();
    setIsScanningWifi(false);
    setConnectionState('disconnected');
    setConnectedHost('');
    setEsp32Status((prev) => ({
      ...prev,
      state: 'idle',
      following: false,
      battery: null,
      batteryV: null,
      voice: null,
    }));
    appendLog('SYS', 'Disconnected manually.');
  }, [
    appendLog,
    cleanupGlobalSocket,
    clearDatetimeInterval,
    clearReconnectTimer,
    clearScanTimer,
    clearVoiceConfirmTimer,
  ]);

  const forgetWifi = useCallback(() => {
    sendCommand({ type: 'wifi_forget' });
    localStorage.removeItem(STORAGE_LAN_IP_KEY);
    localStorage.setItem(STORAGE_HOST_KEY, SETUP_HOTSPOT_IP);
    localStorage.setItem(LEGACY_IP_KEY, SETUP_HOTSPOT_IP);
    setWifiNetworks([]);
    setWifiFlow({
      phase: 'idle',
      ssid: '',
      ip: '',
      message: 'Credentials erased. Join Aura-Setup (192.168.4.1) once Aura reboots.',
    });
    backoffMsRef.current = 1000;
  }, [sendCommand]);

  const resetWifiFlow = useCallback(() => {
    setWifiFlow({ phase: 'idle', ssid: '', ip: '', message: '' });
  }, []);

  const setTtsVoice = useCallback(
    (voice) => {
      const cleanVoice = String(voice || '').trim();
      if (!cleanVoice) return;

      localStorage.setItem(STORAGE_VOICE_KEY, cleanVoice);
      setVoiceError('');
      clearVoiceConfirmTimer();
      pendingVoiceRef.current = cleanVoice;

      sendCommand({ type: 'set_voice', voice: cleanVoice });

      voiceConfirmTimerRef.current = setTimeout(() => {
        if (pendingVoiceRef.current === cleanVoice) {
          pendingVoiceRef.current = null;
          setVoiceError(`Failed to confirm voice "${cleanVoice}". Check device connection.`);
        }
      }, 3000);
    },
    [clearVoiceConfirmTimer, sendCommand]
  );

  // Re-sync local date & time when app resumes from background / window regains focus
  useEffect(() => {
    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        syncDateTime();
      }
    };
    const handleFocus = () => {
      syncDateTime();
    };
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', handleFocus);
    return () => {
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('focus', handleFocus);
    };
  }, [syncDateTime]);

  // Start candidate host discovery on mount (automatically tries saved host, aura-s3.local, 192.168.4.1)
  useEffect(() => {
    const runRef = probeRunIdRef;
    startCandidateDiscovery();
    return () => {
      runRef.current += 1;
      clearReconnectTimer();
      clearScanTimer();
      clearVoiceConfirmTimer();
      clearDatetimeInterval();
    };
  }, [
    startCandidateDiscovery,
    clearReconnectTimer,
    clearScanTimer,
    clearVoiceConfirmTimer,
    clearDatetimeInterval,
  ]);

  const value = {
    esp32Ip,
    connectedHost,
    isConnected,
    connectionState,
    esp32Status,
    cameraFrame,
    chatMessages,
    setChatMessages,
    wifiNetworks,
    isScanningWifi,
    wifiScanError,
    wifiFlow,
    wsLogs,
    clearWsLogs,
    ttsVoice: esp32Status.voice || ttsVoice,
    availableVoices: esp32Status.voices || DEFAULT_TTS_VOICES,
    voiceError,
    setTtsVoice,
    connect,
    disconnect,
    sendCommand,
    scanWifi,
    connectWifiNetwork,
    forgetWifi,
    resetWifiFlow,
    refreshChatHistory,
  };

  return (
    <Esp32Context.Provider value={value}>{children}</Esp32Context.Provider>
  );
}

export function useEsp32() {
  const ctx = useContext(Esp32Context);
  if (!ctx) {
    throw new Error('useEsp32 must be used inside Esp32Provider');
  }
  return ctx;
}
