import React, { useState } from 'react';
import {
  Wifi,
  WifiOff,
  Lock,
  RefreshCw,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Trash2,
} from 'lucide-react';
import { useEsp32 } from '../context/Esp32Context';

function SignalBars({ rssi }) {
  const level = rssi >= -55 ? 4 : rssi >= -67 ? 3 : rssi >= -78 ? 2 : 1;
  return (
    <div className="flex items-end gap-0.5 h-3.5 shrink-0" title={`${rssi} dBm`}>
      {[1, 2, 3, 4].map((bar) => (
        <span
          key={bar}
          className={`w-1 rounded-xs transition-colors ${
            bar <= level ? 'bg-cyan-600' : 'bg-slate-200'
          }`}
          style={{ height: `${bar * 25}%` }}
        />
      ))}
    </div>
  );
}

export default function WifiProvisioningPanel({ showForgetButton = false }) {
  const {
    esp32Ip,
    connectedHost,
    isConnected,
    connectionState,
    esp32Status,
    wifiNetworks,
    isScanningWifi,
    wifiScanError,
    wifiFlow,
    connect,
    disconnect,
    scanWifi,
    connectWifiNetwork,
    forgetWifi,
    resetWifiFlow,
  } = useEsp32();

  const [selectedSsid, setSelectedSsid] = useState('');
  const [wifiPassword, setWifiPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [manualIp, setManualIp] = useState(() => esp32Ip || '');

  const handleManualConnect = async (e) => {
    e.preventDefault();
    const trimmed = manualIp.trim();
    if (!trimmed) return;
    await connect(trimmed);
  };

  const handleSelectNetwork = (net) => {
    resetWifiFlow();
    if (!net.secure) {
      setSelectedSsid('');
      setWifiPassword('');
      connectWifiNetwork(net.ssid, '');
      return;
    }

    if (selectedSsid === net.ssid) {
      setSelectedSsid('');
      setWifiPassword('');
      setShowPassword(false);
    } else {
      setSelectedSsid(net.ssid);
      setWifiPassword('');
      setShowPassword(false);
    }
  };

  const handleSubmitSecuredWifi = (e, ssid) => {
    e.preventDefault();
    const passToSend = wifiPassword;
    setWifiPassword('');
    setShowPassword(false);
    setSelectedSsid('');
    connectWifiNetwork(ssid, passToSend);
  };

  const handleForgetClick = () => {
    if (
      window.confirm(
        'Forget saved Wi-Fi credentials on A.U.R.A? The robot will reboot into Aura-Setup mode.'
      )
    ) {
      forgetWifi();
    }
  };

  return (
    <div className="space-y-3">
      {/* Connection / Rejoining / Setup Instructions */}
      {isConnected ? (
        <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
              <span className="text-[10px] font-bold uppercase text-emerald-800">
                Connected
              </span>
            </div>
            <span className="text-[10px] font-mono font-bold text-emerald-700 bg-white px-2 py-0.5 rounded-full border border-emerald-200">
              {esp32Status.setupMode ? 'Setup Mode' : esp32Status.state || 'idle'}
            </span>
          </div>
          <p className="text-xs font-bold text-slate-900 mt-1 truncate font-mono">
            ws://{connectedHost}:81
          </p>
          <div className="flex items-center justify-between text-[10px] text-slate-500 mt-1.5 pt-1 border-t border-emerald-100">
            <span>{esp32Status.ip ? `IP: ${esp32Status.ip}` : 'WebSocket active'}</span>
            <button
              type="button"
              onClick={disconnect}
              className="text-rose-600 font-bold hover:underline"
            >
              Disconnect
            </button>
          </div>
        </div>
      ) : wifiFlow.phase === 'rejoining' ? (
        <div className="bg-cyan-50/80 border border-cyan-200 rounded-2xl p-3 space-y-1.5">
          <div className="flex items-center gap-2 text-cyan-800">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span className="text-xs font-bold">Switching to Router Network</span>
          </div>
          <p className="text-[11px] text-slate-700 leading-relaxed">
            {wifiFlow.message}
          </p>
        </div>
      ) : (
        <div className="bg-rose-50/70 border border-rose-200 rounded-2xl p-3 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <WifiOff className="w-3.5 h-3.5 text-rose-500" />
              <span className="text-[10px] font-bold uppercase text-rose-700">
                {connectionState === 'connecting'
                  ? 'Searching for A.U.R.A...'
                  : 'Robot Offline'}
              </span>
            </div>
            <span className="text-[10px] font-mono text-rose-600 bg-white px-2 py-0.5 rounded-full border border-rose-200">
              192.168.4.1
            </span>
          </div>
          <ol className="text-[11px] text-slate-700 space-y-1 pl-4 list-decimal">
            <li>Open your laptop Wi-Fi settings</li>
            <li>
              Join <strong className="font-mono text-slate-900">'Aura-Setup'</strong>{' '}
              (password: <strong className="font-mono text-slate-900">aura1234</strong>)
            </li>
            <li>Come back here</li>
          </ol>
        </div>
      )}

      {/* Wi-Fi Join Flow Feedback */}
      {wifiFlow.phase === 'connecting' && isConnected && (
        <div className="bg-cyan-50 border border-cyan-200 rounded-2xl p-2.5 flex items-center gap-2 text-xs text-cyan-900">
          <Loader2 className="w-4 h-4 animate-spin text-cyan-600 shrink-0" />
          <span className="font-medium text-[11px]">{wifiFlow.message}</span>
        </div>
      )}

      {wifiFlow.phase === 'failed' && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-2.5 flex items-center gap-2 text-xs text-rose-700">
          <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
          <span className="font-medium text-[11px]">{wifiFlow.message}</span>
        </div>
      )}

      {wifiFlow.phase === 'connected' && wifiFlow.message && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-2.5 flex items-start gap-2 text-xs text-emerald-800">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span className="font-medium text-[11px]">{wifiFlow.message}</span>
        </div>
      )}

      {/* Scanned 2.4 GHz Networks (only when connected to ESP32) */}
      {isConnected && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase font-bold text-slate-400">
              Nearby 2.4 GHz Networks
            </span>
            <button
              type="button"
              onClick={() => scanWifi(true)}
              disabled={isScanningWifi}
              className="flex items-center gap-1 text-[10px] font-bold bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 px-2.5 py-1 rounded-full transition"
            >
              <RefreshCw
                className={`w-3 h-3 ${isScanningWifi ? 'animate-spin' : ''}`}
              />
              <span>{isScanningWifi ? 'Scanning...' : 'Refresh'}</span>
            </button>
          </div>

          {wifiScanError && (
            <p className="text-[11px] text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-2.5 py-1.5">
              {wifiScanError}
            </p>
          )}

          {!isScanningWifi && wifiNetworks.length === 0 ? (
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-center">
              <p className="text-[11px] text-slate-600">
                No 2.4 GHz networks found. Note: the robot cannot see 5 GHz-only networks.
              </p>
            </div>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
              {wifiNetworks.map((net) => {
                const isExpanded = selectedSsid === net.ssid;
                return (
                  <div
                    key={net.ssid}
                    className="rounded-xl border border-slate-200/80 bg-white overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectNetwork(net)}
                      className="w-full flex items-center justify-between p-2.5 hover:bg-slate-50 transition text-left"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <SignalBars rssi={net.rssi ?? -80} />
                        <span className="font-semibold text-slate-800 truncate text-xs">
                          {net.ssid}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[10px] font-mono text-slate-400">
                          {net.rssi} dBm
                        </span>
                        {net.secure ? (
                          <Lock className="w-3.5 h-3.5 text-slate-500" />
                        ) : (
                          <Wifi className="w-3.5 h-3.5 text-emerald-600" />
                        )}
                      </div>
                    </button>

                    {isExpanded && net.secure && (
                      <form
                        onSubmit={(e) => handleSubmitSecuredWifi(e, net.ssid)}
                        className="px-2.5 pb-2.5 pt-1 border-t border-slate-100 bg-slate-50 space-y-1.5"
                      >
                        <div className="relative">
                          <input
                            type={showPassword ? 'text' : 'password'}
                            value={wifiPassword}
                            onChange={(e) => setWifiPassword(e.target.value)}
                            placeholder={`Password for ${net.ssid}`}
                            className="w-full bg-white border border-slate-200 text-xs rounded-xl pl-3 pr-9 py-1.5 focus:outline-none focus:ring-1 focus:ring-slate-900"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                          >
                            {showPassword ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                        <button
                          type="submit"
                          disabled={wifiFlow.phase === 'connecting'}
                          className="w-full bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-[11px] font-bold py-1.5 rounded-xl transition"
                        >
                          Connect to {net.ssid}
                        </button>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Manual IP Fallback (always shown) */}
      <form
        onSubmit={handleManualConnect}
        className="pt-2 border-t border-slate-100 space-y-1.5"
      >
        <p className="text-[10px] text-slate-500">
          Check the robot&apos;s OLED screen - it shows its IP - and enter it below.
        </p>
        <div className="flex gap-1.5">
          <input
            type="text"
            value={manualIp}
            onChange={(e) => setManualIp(e.target.value)}
            placeholder="Enter ESP32 IP (e.g. 192.168.4.1)"
            className="flex-1 bg-slate-50 border border-slate-200 text-xs rounded-xl px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
          <button
            type="submit"
            disabled={!manualIp.trim()}
            className="px-3 bg-slate-900 text-white text-[11px] font-bold py-1.5 rounded-xl disabled:opacity-40 transition active:scale-95 shrink-0"
          >
            Connect
          </button>
        </div>
      </form>

      {/* Forget Wi-Fi action when enabled (Settings / connected) */}
      {showForgetButton && isConnected && (
        <button
          type="button"
          onClick={handleForgetClick}
          className="w-full py-2 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold flex items-center justify-center gap-1.5 transition"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Forget Wi-Fi</span>
        </button>
      )}
    </div>
  );
}
