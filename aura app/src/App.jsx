import React, { useState, useEffect, useRef, useCallback } from 'react';
import Header from './components/Header';
import HomeTab from './components/HomeTab';
import CameraTab from './components/CameraTab';
import ChatHistory from './components/ChatHistory';
import OledTab from './components/OledTab';
import TimerAlarmsTab from './components/TimerAlarmsTab';
import SnapModal from './components/SnapModal';
import SettingsModal from './components/SettingsModal';
import { useEsp32 } from './context/Esp32Context';

export default function App() {
  const [activeTab, setActiveTab] = useState('home');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isSnapModalOpen, setIsSnapModalOpen] = useState(false);

  // Global Pomodoro / Timer State (synced across Home and Timer)
  const [configuredDuration, setConfiguredDuration] = useState(25 * 60); // default 25 mins
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const [autoSyncOled, setAutoSyncOled] = useState(true);
  const [timerLabel, setTimerLabel] = useState('STUDY FOCUS');

  // OLED Expression state
  const [oledExpression, setOledExpression] = useState('Focus');

  const wasTimerActiveRef = useRef(false);
  const lastTimerTickKeyRef = useRef('');

  // Shared ESP32-S3 WebSocket Context (persists across all pages/tabs)
  const {
    esp32Ip,
    connectedHost,
    isConnected: isWifiConnected,
    connectionState: wsConnectionState,
    esp32Status,
    sendCommand: sendEsp32Command,
  } = useEsp32();

  // Format MM:SS for ESP32-S3 1.3" OLED timer display
  const formatOledTime = useCallback((totalSeconds) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }, []);

  // Pomodoro countdown 1-second interval
  useEffect(() => {
    if (!isTimerRunning) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [isTimerRunning]);

  // Send live timer ticks & completion events over ESP32-S3 WebSocket
  useEffect(() => {
    if (isTimerRunning && secondsLeft > 0) {
      wasTimerActiveRef.current = true;
      const timeStr = formatOledTime(secondsLeft);
      const tickKey = `${timeStr}:${timerLabel}`;
      if (lastTimerTickKeyRef.current !== tickKey) {
        lastTimerTickKeyRef.current = tickKey;
        sendEsp32Command({
          type: 'timer',
          active: true,
          time: timeStr,
          label: timerLabel,
        });
      }
    } else if (secondsLeft === 0 && wasTimerActiveRef.current) {
      wasTimerActiveRef.current = false;
      lastTimerTickKeyRef.current = '';
      setIsTimerRunning(false);
      sendEsp32Command({ type: 'timer', active: false });

      if (autoSyncOled) {
        setOledExpression('Cheerful');
        if (timerLabel !== 'BREAK') {
          sendEsp32Command({ type: 'oled_mood', mood: 'happy' });
        }
      }
    } else if (!isTimerRunning) {
      wasTimerActiveRef.current = false;
      lastTimerTickKeyRef.current = '';
    }
  }, [isTimerRunning, secondsLeft, timerLabel, autoSyncOled, formatOledTime, sendEsp32Command]);

  const handleStartTimer = useCallback(() => {
    const effectiveSeconds = secondsLeft <= 0 ? configuredDuration : secondsLeft;
    if (secondsLeft <= 0) {
      setSecondsLeft(configuredDuration);
    }
    wasTimerActiveRef.current = true;
    const timeStr = formatOledTime(effectiveSeconds);
    lastTimerTickKeyRef.current = `${timeStr}:${timerLabel}`;
    sendEsp32Command({
      type: 'timer',
      active: true,
      time: timeStr,
      label: timerLabel,
    });
    if (autoSyncOled) {
      setOledExpression('Focus');
    }
    setIsTimerRunning(true);
  }, [secondsLeft, configuredDuration, timerLabel, autoSyncOled, formatOledTime, sendEsp32Command]);

  const handlePauseTimer = useCallback(() => {
    wasTimerActiveRef.current = false;
    lastTimerTickKeyRef.current = '';
    setIsTimerRunning(false);
    sendEsp32Command({ type: 'timer', active: false });
  }, [sendEsp32Command]);

  const handleResetTimer = useCallback(() => {
    wasTimerActiveRef.current = false;
    lastTimerTickKeyRef.current = '';
    setIsTimerRunning(false);
    setSecondsLeft(configuredDuration);
    sendEsp32Command({ type: 'timer', active: false });
  }, [configuredDuration, sendEsp32Command]);

  // Calculate formatted HH:MM:SS or MM:SS for Home Tab
  const formatTime = (totalSeconds) => {
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const activeHostLabel = connectedHost || esp32Status.ip || esp32Ip;
  const headerStatusLabel = isWifiConnected
    ? esp32Status.state && esp32Status.state !== 'idle'
      ? `Connected to ${activeHostLabel} • ${esp32Status.state}`
      : esp32Status.following
      ? `Connected to ${activeHostLabel} • following`
      : `Connected to ${activeHostLabel}`
    : wsConnectionState === 'connecting'
    ? 'Connecting...'
    : 'Offline';

  return (
    <div className="min-h-screen bg-slate-300 sm:py-6 flex items-center justify-center p-0">
      {/* Mobile Form Factor Shell: max-w-md mx-auto h-screen flex flex-col bg-gray-100 */}
      <div className="w-full max-w-md h-screen sm:h-[844px] bg-gray-100 flex flex-col sm:rounded-[40px] shadow-2xl relative overflow-hidden sm:border sm:border-slate-300">
        
        {/* 1. Header (Fixed Top) with A.U.R.A Branding and Context Back Button */}
        <Header 
          onOpenSettings={() => setIsSettingsOpen(true)} 
          isOnline={isWifiConnected}
          statusLabel={headerStatusLabel}
          showBack={activeTab !== 'home'}
          onBackToHome={() => setActiveTab('home')}
        />

        {/* Main Scrollable Content Area */}
        <main className="flex-1 overflow-y-auto px-4 pt-3 pb-6 no-scrollbar">
          {activeTab === 'home' && (
            <HomeTab
              onNavigateTab={(tab) => setActiveTab(tab)}
              pomodoroTime={formatTime(secondsLeft)}
              isPomodoroRunning={isTimerRunning}
              batteryLevel={esp32Status.battery}
              batteryVolts={esp32Status.batteryV}
              currentExpression={oledExpression}
            />
          )}

          {activeTab === 'camera' && (
            <CameraTab
              onBackToHome={() => setActiveTab('home')}
              isEsp32Connected={isWifiConnected}
              sendEsp32Command={sendEsp32Command}
            />
          )}

          {activeTab === 'logs' && (
            <ChatHistory 
              onBackToHome={() => setActiveTab('home')}
            />
          )}

          {activeTab === 'oled' && (
            <OledTab
              currentExpression={oledExpression}
              setExternalExpression={setOledExpression}
              onBackToHome={() => setActiveTab('home')}
              sendEsp32Command={sendEsp32Command}
            />
          )}

          {activeTab === 'timer' && (
            <TimerAlarmsTab
              secondsLeft={secondsLeft}
              setSecondsLeft={setSecondsLeft}
              configuredDuration={configuredDuration}
              setConfiguredDuration={setConfiguredDuration}
              isTimerRunning={isTimerRunning}
              setIsTimerRunning={setIsTimerRunning}
              timerLabel={timerLabel}
              setTimerLabel={setTimerLabel}
              onStartTimer={handleStartTimer}
              onPauseTimer={handlePauseTimer}
              onResetTimer={handleResetTimer}
              autoSyncOled={autoSyncOled}
              setAutoSyncOled={setAutoSyncOled}
              onOledSyncChange={(val) => {
                if (val && isTimerRunning) {
                  setOledExpression('Focus');
                }
              }}
              onBackToHome={() => setActiveTab('home')}
            />
          )}
        </main>

        {/* Bottom Navigation removed as requested */}

        {/* Snap & Ask AI Modal */}
        <SnapModal
          isOpen={isSnapModalOpen}
          onClose={() => setIsSnapModalOpen(false)}
          onSaveToLogs={() => {
            setActiveTab('logs');
            setIsSnapModalOpen(false);
          }}
        />

        {/* Settings Modal */}
        <SettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          esp32Ip={esp32Status.ip || esp32Ip}
        />
      </div>
    </div>
  );
}
