export const DEFAULT_TTS_VOICES = [
  'Rebecca',
  'Rubie',
  'Remi',
  'Charlie',
  'Colin',
  'Cooper',
];

export const DEFAULT_TTS_VOICE = 'Rubie';
export const STORAGE_VOICE_KEY = 'aura_tts_voice';

/**
 * Builds the local date, 24-hour time, and Unix epoch payload for ESP32-S3 OLED sync.
 */
export function buildDateTimePayload(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');

  return {
    type: 'datetime',
    date: `${year}-${month}-${day}`,
    time: `${hours}:${minutes}`,
    epoch: now.getTime(),
  };
}

/**
 * Normalizes a numeric battery percentage into an integer between 0 and 100, or null.
 */
export function normalizeBatteryPercent(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  return Math.max(0, Math.min(100, Math.round(num)));
}

/**
 * Normalizes a numeric battery voltage reading, or returns null when absent/invalid.
 */
export function normalizeBatteryVolts(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  return num;
}

/**
 * Safely parses an incoming ESP32-S3 WebSocket text frame into a normalized event object.
 * Unknown or malformed frames return null/{ kind: 'ignored' } without throwing.
 */
export function parseEsp32Message(rawData) {
  if (typeof rawData !== 'string') return null;

  let payload;
  try {
    payload = JSON.parse(rawData);
  } catch {
    return null;
  }

  if (!payload || typeof payload !== 'object' || typeof payload.type !== 'string') {
    return { kind: 'ignored' };
  }

  switch (payload.type) {
    case 'status': {
      const rawVoices = Array.isArray(payload.voices)
        ? payload.voices.filter((v) => typeof v === 'string' && v.trim().length > 0)
        : [];
      return {
        kind: 'status',
        state: typeof payload.state === 'string' && payload.state ? payload.state : 'idle',
        following: Boolean(payload.following),
        setupMode: Boolean(payload.setupMode),
        ip: typeof payload.ip === 'string' ? payload.ip : '',
        streamUrl: typeof payload.streamUrl === 'string' ? payload.streamUrl : '',
        battery: normalizeBatteryPercent(payload.battery),
        batteryV: normalizeBatteryVolts(payload.batteryV),
        voice: typeof payload.voice === 'string' && payload.voice.trim() ? payload.voice.trim() : null,
        voices: rawVoices.length > 0 ? rawVoices : null,
      };
    }

    case 'battery':
      return {
        kind: 'battery',
        percent: normalizeBatteryPercent(payload.percent),
        volts: normalizeBatteryVolts(payload.volts),
      };

    case 'battery_status': {
      const volts = normalizeBatteryVolts(payload.voltage);
      const percent = normalizeBatteryPercent(payload.percent);
      const rawPercent = normalizeBatteryVolts(payload.percent);
      const disconnectedGauge = rawPercent === 0 && volts === 0;
      return {
        kind: 'battery_status',
        disconnectedGauge,
        percent: disconnectedGauge ? null : percent,
        volts: disconnectedGauge ? null : volts,
      };
    }

    case 'wifi_list':
      return {
        kind: 'wifi_list',
        networks: Array.isArray(payload.networks) ? payload.networks : [],
      };

    case 'wifi':
      return {
        kind: 'wifi',
        state: payload.state,
        ssid: payload.ssid,
        ip: payload.ip,
      };

    case 'wake':
      return { kind: 'wake' };

    case 'frame':
      return {
        kind: 'frame',
        image: typeof payload.image === 'string' ? payload.image : '',
      };

    case 'transcript':
      return {
        kind: 'transcript',
        role: payload.role,
        text: typeof payload.text === 'string' ? payload.text : '',
        timestamp: payload.timestamp,
      };

    default:
      return { kind: 'ignored' };
  }
}
