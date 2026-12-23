import React, { useState } from 'react';
import { 
  BatteryCharging, 
  Wifi, 
  WifiOff,
  MessageSquareText, 
  Tv, 
  Camera, 
  ChevronRight, 
  X,
  Zap,
  Clock
} from 'lucide-react';
import Aura3DModel from './Aura3DModel';
import WifiProvisioningPanel from './WifiProvisioningPanel';
import GlassModal from './GlassModal';
import { useEsp32 } from '../context/Esp32Context';

function BatteryLevelIcon({ percent, hasBattery, className = 'w-5 h-5' }) {
  const clamped = hasBattery ? Math.max(0, Math.min(100, percent)) : 0;
  const fillWidth = hasBattery ? (clamped / 100) * 12 : 0;
  const colorClass = !hasBattery
    ? 'text-slate-400'
    : clamped < 20
    ? 'text-red-500'
    : 'text-emerald-600';

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`${className} ${colorClass}`}
    >
      <rect width="16" height="10" x="2" y="7" rx="2" ry="2" />
      {fillWidth > 0 && (
        <rect
          x="4"
          y="9"
          width={fillWidth}
          height="6"
          rx="1"
          fill="currentColor"
          stroke="none"
        />
      )}
      <line x1="22" x2="22" y1="11" y2="13" />
    </svg>
  );
}

export default function HomeTab({ 
  onNavigateTab, 
  pomodoroTime: _pomodoroTime = '25:00', 
  isPomodoroRunning: _isPomodoroRunning = false,
  batteryLevel: propBatteryLevel,
  batteryVolts: propBatteryVolts,
  currentExpression = 'Focus',
}) {
  const {
    isConnected: isWifiConnected,
    connectionState,
    esp32Status,
    wifiFlow,
  } = useEsp32();

  const resolvedBattery =
    propBatteryLevel !== undefined ? propBatteryLevel : esp32Status?.battery ?? null;
  const resolvedVolts =
    propBatteryVolts !== undefined ? propBatteryVolts : esp32Status?.batteryV ?? null;
  const hasBattery = typeof resolvedBattery === 'number' && !Number.isNaN(resolvedBattery);
  const batteryText = hasBattery ? `${resolvedBattery}%` : '--%';
  const batteryAriaLabel = hasBattery
    ? `Battery ${resolvedBattery} percent`
    : 'Battery percentage unavailable';

  const [isCharging, setIsCharging] = useState(false);
  const [showBatteryPopup, setShowBatteryPopup] = useState(false);
  const [showWifiPopup, setShowWifiPopup] = useState(false);

  const showInlineSetupPanel =
    (isWifiConnected && esp32Status?.setupMode) ||
    wifiFlow?.phase === 'rejoining' ||
    wifiFlow?.phase === 'connecting' ||
    wifiFlow?.phase === 'failed';

  return (
    <div className="space-y-4 pb-6 relative">
      
      {/* 1. A.U.R.A 3D Model (Top Section) */}
      <section className="w-full">
        <Aura3DModel currentExpression={currentExpression} />
      </section>

      {/* 2. Battery, Camera, and Wi-Fi Separate Boxes with Popups Above */}
      <section className="relative px-1">
        
        {/* --- BATTERY POPUP MODAL (Control Center Frosted Glass + Scale/Fade) --- */}
        <GlassModal
          isOpen={showBatteryPopup}
          onClose={() => setShowBatteryPopup(false)}
          containerClassName="w-full max-w-xs sm:max-w-sm"
        >
          <div className="w-full bg-white rounded-3xl p-4.5 border border-slate-200/80 shadow-xl">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className={`w-7 h-7 rounded-full flex items-center justify-center ${
                  !hasBattery
                    ? 'bg-slate-100'
                    : resolvedBattery < 20
                    ? 'bg-rose-50'
                    : 'bg-emerald-50'
                }`}>
                  <BatteryLevelIcon percent={resolvedBattery} hasBattery={hasBattery} className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-900 leading-tight">Battery Details</h4>
                  <span className="text-[10px] text-slate-400">
                    {typeof resolvedVolts === 'number' ? `${resolvedVolts.toFixed(2)}V LiPo Cell` : '--V LiPo Cell'}
                  </span>
                </div>
              </div>
              <button
                onClick={() => setShowBatteryPopup(false)}
                className="w-6 h-6 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="my-3 flex items-center justify-between">
              <div>
                <span className="text-3xl font-extrabold text-slate-900 font-mono tracking-tight">
                  {batteryText}
                </span>
                <span className="text-[11px] font-semibold text-emerald-600 block mt-0.5">
                  {isCharging ? '⚡ Fast Charging' : 'Normal Discharge'}
                </span>
              </div>

              <div className="text-right">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">
                  How long it lasts
                </span>
                <span className="text-sm font-bold text-slate-800 font-mono">
                  ~5.4 hrs left
                </span>
              </div>
            </div>

            <div className="w-full bg-slate-100 rounded-full h-2.5 p-0.5 border border-slate-200/80 mb-3">
              <div 
                className={`h-full rounded-full transition-all duration-300 ${
                  isCharging ? 'bg-gradient-to-r from-amber-400 to-emerald-500' : 'bg-emerald-500'
                }`}
                style={{ width: `${hasBattery ? resolvedBattery : 0}%` }}
              />
            </div>

            <div className="bg-slate-50 rounded-2xl p-2.5 border border-slate-100 flex items-center justify-between text-[11px]">
              <div>
                <span className="text-slate-400 text-[9px] block uppercase font-bold">Health</span>
                <strong className="text-emerald-700 font-mono">98% Good</strong>
              </div>
              <div className="h-5 w-px bg-slate-200"></div>
              <div>
                <span className="text-slate-400 text-[9px] block uppercase font-bold">Current</span>
                <strong className="text-slate-800 font-mono">180 mA</strong>
              </div>
              <div className="h-5 w-px bg-slate-200"></div>
              <div>
                <span className="text-slate-400 text-[9px] block uppercase font-bold">Temp</span>
                <strong className="text-slate-800 font-mono">31.2° C</strong>
              </div>
            </div>

            <button
              onClick={() => setIsCharging(!isCharging)}
              className={`w-full mt-3 py-2 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition active:scale-95 border ${
                isCharging
                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                  : 'bg-slate-900 text-white border-slate-900'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>{isCharging ? 'Disconnect Charger' : 'Connect Fast Charger'}</span>
            </button>
          </div>
        </GlassModal>

        {/* --- WIFI POPUP MODAL (Real ESP32-S3 Provisioning Panel) --- */}
        <GlassModal
          isOpen={showWifiPopup}
          onClose={() => setShowWifiPopup(false)}
          containerClassName="w-full max-w-xs sm:max-w-sm"
        >
          <div className="w-full bg-white rounded-3xl p-4.5 border border-slate-200/80 shadow-xl max-h-[75vh] overflow-y-auto no-scrollbar">
            <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className={`w-7 h-7 rounded-full flex items-center justify-center ${
                  isWifiConnected ? 'bg-cyan-50 text-cyan-600' : 'bg-rose-50 text-rose-600'
                }`}>
                  {isWifiConnected ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-900 leading-tight">Wi-Fi Provisioning</h4>
                  <span className={`text-[10px] font-semibold ${isWifiConnected ? 'text-emerald-600' : 'text-rose-500'}`}>
                    {isWifiConnected
                      ? `ESP32 Connected (${esp32Status?.setupMode ? 'Setup Mode' : esp32Status?.state || 'idle'})`
                      : connectionState === 'connecting'
                      ? 'Connecting...'
                      : 'Offline'}
                  </span>
                </div>
              </div>
              <button
                onClick={() => setShowWifiPopup(false)}
                className="w-6 h-6 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <WifiProvisioningPanel showForgetButton />
          </div>
        </GlassModal>

        {/* 3 Separate Boxes for Battery, Camera, and Wi-Fi */}
        <div className="flex items-center justify-between gap-2.5">
          
          {/* SEPARATE BOX 1: Battery Box (Left) */}
          <button
            onClick={() => {
              setShowBatteryPopup(!showBatteryPopup);
              setShowWifiPopup(false);
            }}
            aria-label={batteryAriaLabel}
            className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-2xl border transition-all duration-200 active:scale-95 shadow-xs ${
              showBatteryPopup
                ? 'bg-slate-900 text-white border-slate-900 shadow-md ring-2 ring-slate-900/10'
                : 'bg-white hover:bg-slate-50 text-slate-800 border-slate-200/90'
            }`}
            title="Battery Details"
          >
            <div className="relative shrink-0">
              {isCharging ? (
                <BatteryCharging className="w-5 h-5 text-amber-500 animate-pulse" />
              ) : (
                <BatteryLevelIcon percent={resolvedBattery} hasBattery={hasBattery} className="w-5 h-5" />
              )}
            </div>
            <span className="text-xs font-bold font-mono tracking-tight">
              {batteryText}
            </span>
          </button>

          {/* SEPARATE BOX 2: Camera Box (Next to Battery) */}
          <button
            onClick={() => {
              setShowBatteryPopup(false);
              setShowWifiPopup(false);
              onNavigateTab('camera');
            }}
            className="flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-2xl border border-slate-200/90 bg-white hover:bg-slate-50 text-slate-800 transition-all duration-200 active:scale-95 shadow-xs group"
            title="Open Camera Feed"
          >
            <div className="relative shrink-0">
              <Camera className="w-5 h-5 text-rose-500 group-hover:scale-110 transition-transform" />
            </div>
            <span className="text-xs font-bold tracking-tight text-slate-800">
              Camera
            </span>
          </button>

          {/* SEPARATE BOX 3: Wi-Fi Box (Right) */}
          <button
            onClick={() => {
              setShowWifiPopup(!showWifiPopup);
              setShowBatteryPopup(false);
            }}
            className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-2xl border transition-all duration-200 active:scale-95 shadow-xs ${
              showWifiPopup
                ? 'bg-slate-900 text-white border-slate-900 shadow-md ring-2 ring-slate-900/10'
                : isWifiConnected
                ? 'bg-white hover:bg-slate-50 text-slate-800 border-slate-200/90'
                : 'bg-white hover:bg-rose-50/50 text-slate-800 border-rose-200/90'
            }`}
            title={isWifiConnected ? 'Wi-Fi Connected' : 'Wi-Fi Setup / Offline'}
          >
            <div className="relative shrink-0">
              {isWifiConnected ? (
                <>
                  <Wifi className="w-5 h-5 text-cyan-600" />
                  <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500"></span>
                </>
              ) : (
                <>
                  <WifiOff className="w-5 h-5 text-rose-500" />
                  <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-rose-500"></span>
                </>
              )}
            </div>
          </button>

        </div>
      </section>

      {/* Auto-shown Inline Wi-Fi Setup Panel when setupMode:true or joining router */}
      {showInlineSetupPanel && !showWifiPopup && (
        <section className="rounded-3xl bg-white p-4 border border-slate-200/90 shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-800">
              A.U.R.A Wi-Fi Setup
            </span>
            <span className="text-[10px] font-mono text-cyan-700 bg-cyan-50 px-2 py-0.5 rounded-full border border-cyan-200">
              2.4 GHz
            </span>
          </div>
          <WifiProvisioningPanel />
        </section>
      )}

      {/* 3. Primary Navigation Buttons (Stacked One Below the Other) */}
      <div className="space-y-3 pt-1">
        
        {/* BUTTON 1: Chat History */}
        <button
          onClick={() => onNavigateTab('logs')}
          className="w-full rounded-3xl bg-white hover:bg-slate-50 p-4 border border-slate-200/90 shadow-xs flex items-center justify-between group transition-all duration-200 active:scale-[0.98] text-left"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 flex items-center justify-center shrink-0">
              <MessageSquareText className="w-7 h-7 text-emerald-600 group-hover:scale-110 transition-transform" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-slate-900 leading-snug">
                  Chat History
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                ESP32 WebSocket messages & study chat
              </p>
            </div>
          </div>

          <div className="w-8 h-8 rounded-full bg-slate-100 group-hover:bg-slate-200 group-hover:text-slate-800 flex items-center justify-center text-slate-400 transition-colors shrink-0">
            <ChevronRight className="w-4 h-4" />
          </div>
        </button>

        {/* BUTTON 2: Display Theme */}
        <button
          onClick={() => onNavigateTab('oled')}
          className="w-full rounded-3xl bg-white hover:bg-slate-50 p-4 border border-slate-200/90 shadow-xs flex items-center justify-between group transition-all duration-200 active:scale-[0.98] text-left"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 flex items-center justify-center shrink-0">
              <Tv className="w-7 h-7 text-cyan-600 group-hover:scale-110 transition-transform" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-slate-900 leading-snug">
                  Display Theme
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Facial expressions, cyber fonts & custom text
              </p>
            </div>
          </div>

          <div className="w-8 h-8 rounded-full bg-slate-100 group-hover:bg-slate-200 group-hover:text-slate-800 flex items-center justify-center text-slate-400 transition-colors shrink-0">
            <ChevronRight className="w-4 h-4" />
          </div>
        </button>

        {/* BUTTON 3: Timer */}
        <button
          onClick={() => onNavigateTab('timer')}
          className="w-full rounded-3xl bg-white hover:bg-slate-50 p-4 border border-slate-200/90 shadow-xs flex items-center justify-between group transition-all duration-200 active:scale-[0.98] text-left"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 flex items-center justify-center shrink-0">
              <Clock className="w-7 h-7 text-violet-600 group-hover:scale-110 transition-transform" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-slate-900 leading-snug">
                  Timer
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Pomodoro study sessions & custom timer
              </p>
            </div>
          </div>

          <div className="w-8 h-8 rounded-full bg-slate-100 group-hover:bg-slate-200 group-hover:text-slate-800 flex items-center justify-center text-slate-400 transition-colors shrink-0">
            <ChevronRight className="w-4 h-4" />
          </div>
        </button>

      </div>

    </div>
  );
}
