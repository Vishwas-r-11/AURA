import React, { useState } from 'react';
import { 
  X, 
  Settings, 
  Wifi, 
  Volume2, 
  Cpu, 
  Trash2,
  Terminal,
  ChevronDown,
  Mic,
  Check
} from 'lucide-react';
import { useEsp32 } from '../context/Esp32Context';
import WifiProvisioningPanel from './WifiProvisioningPanel';
import GlassModal from './GlassModal';
import { DEFAULT_TTS_VOICES } from '../utils/esp32Messages';

export default function SettingsModal({ isOpen, onClose, esp32Ip = '' }) {
  const {
    isConnected,
    connectedHost,
    esp32Status,
    forgetWifi,
    scanWifi,
    wsLogs,
    clearWsLogs,
    ttsVoice,
    availableVoices,
    voiceError,
    setTtsVoice,
  } = useEsp32();
  const voiceOptions =
    Array.isArray(availableVoices) && availableVoices.length > 0
      ? availableVoices
      : DEFAULT_TTS_VOICES;
  const [volume, setVolume] = useState(75);
  const [showChangeNetwork, setShowChangeNetwork] = useState(false);
  const [showVoiceOptions, setShowVoiceOptions] = useState(false);
  const [showDebugLog, setShowDebugLog] = useState(false);

  const handleForgetWifi = () => {
    if (
      window.confirm(
        'Forget saved Wi-Fi credentials on A.U.R.A? The robot will reboot into Aura-Setup mode.'
      )
    ) {
      forgetWifi();
      setShowChangeNetwork(false);
    }
  };

  const handleOpenChangeNetwork = () => {
    const next = !showChangeNetwork;
    setShowChangeNetwork(next);
    if (next && isConnected) {
      scanWifi(true);
    }
  };

  return (
    <GlassModal isOpen={isOpen} onClose={onClose} align="sheet" containerClassName="w-full max-w-md">
      <div className="w-full bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200/80 shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-800 flex items-center justify-center border border-slate-200">
              <Settings className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">A.U.R.A Settings</h3>
              <p className="text-[11px] text-slate-500">Autonomous Universal Robotic Assistant</p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto space-y-4 no-scrollbar">
          {/* Device Telemetry Banner */}
          <div className="bg-slate-900 text-white rounded-2xl p-4 space-y-2 border border-slate-800 shadow-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-emerald-400" />
                <span className="font-bold text-xs">A.U.R.A Core V2</span>
              </div>
              <span className="text-[10px] font-mono text-emerald-400 bg-emerald-950/60 border border-emerald-800 px-2 py-0.5 rounded-full">
                FW 1.14.2
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800 text-[11px] font-mono">
              <div>
                <span className="text-slate-400 block text-[9px]">BATTERY</span>
                <span className="text-white font-bold">
                  {typeof esp32Status?.batteryV === 'number'
                    ? `${esp32Status.batteryV.toFixed(2)}V LiPo`
                    : typeof esp32Status?.battery === 'number'
                    ? `${esp32Status.battery}%`
                    : '--%'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px]">MESH IP</span>
                <span className="text-white font-bold">
                  {esp32Status?.ip || connectedHost || esp32Ip || 'Not set'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px]">UPTIME</span>
                <span className="text-white font-bold">4h 12m</span>
              </div>
            </div>
          </div>

          {/* Wi-Fi Network Management (collapsed under Settings when setupMode is false) */}
          <div className="bg-slate-50 rounded-2xl p-3.5 border border-slate-200/80 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-cyan-600">
                  <Wifi className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-xs font-bold text-slate-900 block">Wi-Fi Network</span>
                  <span className="text-[10px] text-slate-500">
                    {isConnected
                      ? esp32Status?.setupMode
                        ? 'Setup Mode (192.168.4.1)'
                        : `Connected (${connectedHost || esp32Status?.ip})`
                      : 'Not connected'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleOpenChangeNetwork}
                  className="text-[10px] font-bold bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 px-2.5 py-1 rounded-full transition"
                >
                  {showChangeNetwork ? 'Hide' : 'Change network'}
                </button>
                {isConnected && (
                  <button
                    type="button"
                    onClick={handleForgetWifi}
                    className="text-[10px] font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-2.5 py-1 rounded-full flex items-center gap-1 transition"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Forget Wi-Fi</span>
                  </button>
                )}
              </div>
            </div>

            {showChangeNetwork && (
              <div className="pt-2 border-t border-slate-200/70">
                <WifiProvisioningPanel />
              </div>
            )}
          </div>

          {/* Speaker Volume Slider */}
          <div className="bg-slate-50 rounded-2xl p-3.5 border border-slate-200/80 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-slate-700" />
                <span className="text-xs font-bold text-slate-900">TTS Speaker Volume</span>
              </div>
              <span className="text-xs font-mono font-bold text-slate-700">{volume}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              value={volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-slate-900"
            />
          </div>

          {/* TTS Voice Selector */}
          <div className="bg-slate-50 rounded-2xl p-3.5 border border-slate-200/80 space-y-2.5">
            <button
              type="button"
              onClick={() => setShowVoiceOptions((prev) => !prev)}
              aria-expanded={showVoiceOptions}
              aria-label={`Available Voice, currently ${ttsVoice}`}
              className="w-full flex items-center justify-between text-left"
            >
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-700">
                  <Mic className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-xs font-bold text-slate-900 block">Available Voice</span>
                  <span className="text-[10px] text-slate-500">Robot speech voice</span>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-bold bg-white text-slate-800 border border-slate-200 px-2.5 py-1 rounded-full">
                  {ttsVoice}
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-slate-400 transition-transform ${
                    showVoiceOptions ? 'rotate-180' : ''
                  }`}
                />
              </div>
            </button>

            {voiceError && (
              <p
                role="alert"
                className="text-[11px] text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-2.5 py-1.5"
              >
                {voiceError}
              </p>
            )}

            {showVoiceOptions && (
              <div
                role="listbox"
                aria-label="Available voices"
                className="flex flex-col gap-1.5 pt-2 border-t border-slate-200/70"
              >
                {voiceOptions.map((voice) => {
                  const isSelected = ttsVoice === voice;
                  return (
                    <button
                      key={voice}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        setTtsVoice(voice);
                        setShowVoiceOptions(false);
                      }}
                      className={`w-full py-2 px-3 rounded-xl text-xs font-bold border transition flex items-center justify-between text-left ${
                        isSelected
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
                      }`}
                    >
                      <span>{voice}</span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Collapsible WebSocket Debug Log Panel */}
          <section className="rounded-3xl bg-white border border-slate-200/90 shadow-xs overflow-hidden">
            <button
              type="button"
              onClick={() => setShowDebugLog(!showDebugLog)}
              className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-slate-50 transition"
            >
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-slate-600" />
                <span className="text-xs font-bold text-slate-800">
                  WebSocket Debug Log ({wsLogs.length})
                </span>
              </div>
              <ChevronDown
                className={`w-4 h-4 text-slate-400 transition-transform ${
                  showDebugLog ? 'rotate-180' : ''
                }`}
              />
            </button>

            {showDebugLog && (
              <div className="border-t border-slate-100 p-3 bg-slate-950 text-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono text-slate-400">
                    ws://:81 raw frames (passwords masked)
                  </span>
                  <button
                    type="button"
                    onClick={clearWsLogs}
                    className="flex items-center gap-1 text-[10px] text-slate-400 hover:text-white"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Clear</span>
                  </button>
                </div>
                <div className="max-h-40 overflow-y-auto space-y-1 font-mono text-[10px]">
                  {wsLogs.length === 0 ? (
                    <p className="text-slate-500">No WebSocket frames logged yet.</p>
                  ) : (
                    wsLogs.map((entry) => (
                      <div key={entry.id} className="break-all leading-relaxed">
                        <span className="text-slate-500">[{entry.time}]</span>{' '}
                        <span
                          className={
                            entry.dir === 'TX'
                              ? 'text-amber-400 font-bold'
                              : entry.dir === 'RX'
                              ? 'text-emerald-400 font-bold'
                              : 'text-cyan-400 font-bold'
                          }
                        >
                          {entry.dir}
                        </span>{' '}
                        <span className="text-slate-200">{entry.text}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Close button */}
          <button
            onClick={onClose}
            className="w-full bg-slate-900 hover:bg-slate-800 text-white rounded-full py-3 text-xs font-semibold shadow-md transition active:scale-[0.98]"
          >
            Apply & Close
          </button>
        </div>
      </div>
    </GlassModal>
  );
}
