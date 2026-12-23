import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  ArrowLeft,
  Camera, 
  Zap, 
  ZapOff, 
  Moon, 
  Grid, 
  Loader2
} from 'lucide-react';
import { useEsp32 } from '../context/Esp32Context';

export default function CameraTab({
  onBackToHome,
  isEsp32Connected: propConnected,
  sendEsp32Command: propSendCommand
}) {
  const esp32 = useEsp32();
  const isConnected = propConnected ?? esp32.isConnected;
  const sendCommand = propSendCommand ?? esp32.sendCommand;
  const deviceIp = (esp32.esp32Status?.ip || esp32.connectedHost || esp32.esp32Ip || '').trim();
  const isFollowing = Boolean(esp32.esp32Status?.following);

  const streamUrl =
    esp32.esp32Status?.streamUrl || (deviceIp ? `http://${deviceIp}:82/stream` : '');

  const [torchOn, setTorchOn] = useState(false);
  const [nightVision, setNightVision] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [isStreamEnabled, setIsStreamEnabled] = useState(true);
  const [isScanningPrompt, setIsScanningPrompt] = useState(false);

  const [streamStatus, setStreamStatus] = useState(
    !deviceIp ? 'no_ip' : isFollowing ? 'following' : 'loading'
  ); // 'no_ip' | 'loading' | 'live' | 'reconnecting' | 'following' | 'paused'
  const [streamInstanceKey, setStreamInstanceKey] = useState(0);
  const [isImgMounted, setIsImgMounted] = useState(Boolean(streamUrl && !isFollowing));

  const retryTimeoutRef = useRef(null);
  const probeAbortRef = useRef(null);
  const isMountedRef = useRef(true);

  const clearStreamTimers = useCallback(() => {
    if (retryTimeoutRef.current) {
      clearTimeout(retryTimeoutRef.current);
      retryTimeoutRef.current = null;
    }
    if (probeAbortRef.current) {
      probeAbortRef.current.abort();
      probeAbortRef.current = null;
    }
  }, []);

  // Track mount status & stop stream when screen closes so robot is not kept busy
  useEffect(() => {
    isMountedRef.current = true;
    if (isConnected && sendCommand) {
      sendCommand({ type: 'cam_stream', enabled: true });
    }
    return () => {
      isMountedRef.current = false;
      clearStreamTimers();
      setIsImgMounted(false);
      if (sendCommand) {
        sendCommand({ type: 'cam_stream', enabled: false });
      }
    };
  }, [isConnected, sendCommand, clearStreamTimers]);

  // React to changes in deviceIp, following state, or stream toggle
  useEffect(() => {
    clearStreamTimers();

    if (!deviceIp) {
      setStreamStatus('no_ip');
      setIsImgMounted(false);
      return;
    }

    if (isFollowing) {
      setStreamStatus('following');
      setIsImgMounted(false);
      return;
    }

    if (!isStreamEnabled) {
      setStreamStatus('paused');
      setIsImgMounted(false);
      return;
    }

    setStreamStatus('loading');
    setStreamInstanceKey((prev) => prev + 1);
    setIsImgMounted(true);
  }, [deviceIp, isFollowing, isStreamEnabled, clearStreamTimers]);

  const scheduleRetry = useCallback(() => {
    clearStreamTimers();
    if (!isMountedRef.current || !deviceIp || !isStreamEnabled || isFollowing) {
      return;
    }
    retryTimeoutRef.current = setTimeout(() => {
      if (!isMountedRef.current || !deviceIp || !isStreamEnabled || isFollowing) {
        return;
      }
      setStreamStatus('loading');
      setStreamInstanceKey((prev) => prev + 1);
      setIsImgMounted(true);
    }, 3000);
  }, [clearStreamTimers, deviceIp, isStreamEnabled, isFollowing]);

  const handleStreamError = async () => {
    if (!isMountedRef.current || !streamUrl || !isStreamEnabled) return;

    setIsImgMounted(false);

    if (isFollowing) {
      setStreamStatus('following');
      return;
    }

    setStreamStatus('reconnecting');

    // Probe stream URL briefly to detect HTTP 409 (robot is following)
    try {
      const controller = new AbortController();
      probeAbortRef.current = controller;
      const timeoutId = setTimeout(() => controller.abort(), 1500);

      const response = await fetch(streamUrl, {
        method: 'GET',
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      const status = response.status;
      controller.abort();

      if (!isMountedRef.current) return;

      if (status === 409) {
        setStreamStatus('following');
        return;
      }
    } catch {
      // Network drop, timeout, or CORS — fall through to Reconnecting retry
    }

    if (isMountedRef.current) {
      scheduleRetry();
    }
  };

  const handleStreamLoad = () => {
    if (!isMountedRef.current) return;
    clearStreamTimers();
    setStreamStatus('live');
  };

  const handleToggleCamStream = () => {
    const nextEnabled = !isStreamEnabled;
    setIsStreamEnabled(nextEnabled);
    if (sendCommand) {
      sendCommand({ type: 'cam_stream', enabled: nextEnabled });
    }
  };

  const handleCaptureAiScan = () => {
    if (sendCommand) {
      sendCommand({
        type: 'ask',
        prompt: 'Describe what you see in front of you.',
      });
    }
    setIsScanningPrompt(true);
    setTimeout(() => setIsScanningPrompt(false), 2000);
  };

  const hasLiveImage = isImgMounted && streamStatus === 'live';

  return (
    <div className="space-y-4 pb-6">
      
      {/* Top Header with Back to Dashboard button */}
      <div className="flex items-center justify-between pb-1 border-b border-slate-200/60">
        <div className="flex items-center gap-2">
          {onBackToHome && (
            <button
              onClick={onBackToHome}
              className="w-8 h-8 rounded-full bg-white hover:bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 transition active:scale-95 shadow-2xs"
              title="Back to Home"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div>
            <h2 className="text-base font-bold text-slate-900 tracking-tight leading-tight">
              Robot Camera Feed
            </h2>
            <p className="text-[11px] text-slate-500">
              ESP32-CAM OV3660 • 3MP
            </p>
          </div>
        </div>

        <button
          onClick={handleToggleCamStream}
          title={isStreamEnabled ? 'Stop Live Camera Stream' : 'Start Live Camera Stream'}
          className="flex items-center gap-1.5 bg-red-50 text-red-600 text-[11px] px-2.5 py-1 rounded-full font-semibold border border-red-200 shrink-0 transition active:scale-95"
        >
          <span className={`w-2 h-2 rounded-full bg-red-500 ${isStreamEnabled ? 'animate-pulse' : 'opacity-40'}`}></span>
          <span>{isStreamEnabled ? 'LIVE' : 'PAUSED'}</span>
        </button>
      </div>

      {/* Main Viewfinder Card (Stacked Section) */}
      <div className={`relative rounded-3xl overflow-hidden border-2 shadow-lg bg-black ${
        nightVision ? 'border-emerald-600' : 'border-slate-800'
      }`}>
        <div className="relative w-full h-72 sm:h-80 overflow-hidden bg-black">
          {/* Live MJPEG Stream directly from http://<S3_IP>:82/stream */}
          {isImgMounted && streamUrl && (
            <img
              key={`mjpeg-${streamInstanceKey}`}
              src={streamUrl}
              alt="Robot Camera Stream"
              onLoad={handleStreamLoad}
              onError={handleStreamError}
              className={`w-full h-full object-contain transition-all duration-300 ${
                hasLiveImage ? 'opacity-100' : 'opacity-0'
              } ${
                nightVision ? 'filter brightness-125 contrast-125 hue-rotate-90 saturate-50' : ''
              }`}
              style={{
                transform: `scale(${zoomLevel})`,
                transition: 'transform 0.3s ease-out',
              }}
            />
          )}

          {/* Stream Status / Fallback Messages inside the black box */}
          {streamStatus !== 'live' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center pointer-events-none z-0">
              {streamStatus === 'no_ip' && (
                <p className="text-xs font-medium text-slate-300">
                  Connect to the device in Settings
                </p>
              )}
              {streamStatus === 'following' && (
                <p className="text-xs font-medium text-amber-300">
                  Robot is following, stop first
                </p>
              )}
              {streamStatus === 'reconnecting' && (
                <div className="flex flex-col items-center gap-2">
                  <Loader2 className="w-5 h-5 text-slate-300 animate-spin" />
                  <p className="text-xs font-medium text-slate-300">
                    Reconnecting...
                  </p>
                </div>
              )}
              {streamStatus === 'loading' && (
                <Loader2 className="w-6 h-6 text-slate-400 animate-spin" />
              )}
              {streamStatus === 'paused' && (
                <p className="text-xs font-medium text-slate-400">
                  Camera stream paused
                </p>
              )}
            </div>
          )}

          {/* Dark gradient overlay */}
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/50 pointer-events-none"></div>

          {/* Top Quick Controls Overlay */}
          <div className="absolute top-3 left-3 right-3 flex items-center justify-end text-white z-10">
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setTorchOn(!torchOn)}
                title="Toggle LED Torch"
                className={`w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-md border transition ${
                  torchOn
                    ? 'bg-amber-400 text-slate-900 border-amber-300'
                    : 'bg-black/60 text-white border-white/10'
                }`}
              >
                {torchOn ? <Zap className="w-4 h-4 fill-current" /> : <ZapOff className="w-4 h-4" />}
              </button>

              <button
                onClick={() => setNightVision(!nightVision)}
                title="Toggle Night Vision"
                className={`w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-md border transition ${
                  nightVision
                    ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                    : 'bg-black/60 text-white border-white/10'
                }`}
              >
                <Moon className="w-4 h-4" />
              </button>

              <button
                onClick={() => setShowGrid(!showGrid)}
                title="Toggle Grid Overlay"
                className={`w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-md border transition ${
                  showGrid
                    ? 'bg-white text-slate-900 border-white'
                    : 'bg-black/60 text-white border-white/10'
                }`}
              >
                <Grid className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Bottom Zoom & Snapshot HUD */}
          <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-white z-10">
            {/* Zoom Selector */}
            <div className="flex items-center gap-1 bg-black/60 backdrop-blur-md p-1 rounded-full border border-white/10">
              {[1, 1.5, 2].map((z) => (
                <button
                  key={z}
                  onClick={() => setZoomLevel(z)}
                  className={`w-7 h-7 rounded-full text-[10px] font-bold font-mono transition ${
                    zoomLevel === z
                      ? 'bg-white text-slate-900'
                      : 'text-white hover:bg-white/20'
                  }`}
                >
                  {z}x
                </button>
              ))}
            </div>

            {/* Tap to Snap Button */}
            <button
              onClick={handleCaptureAiScan}
              disabled={isScanningPrompt}
              className="flex items-center gap-1.5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 px-4 py-2 rounded-full font-bold text-xs shadow-lg transition active:scale-95"
            >
              <Camera className="w-4 h-4" />
              <span>{isScanningPrompt ? 'Analyzing...' : 'Capture AI Scan'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
