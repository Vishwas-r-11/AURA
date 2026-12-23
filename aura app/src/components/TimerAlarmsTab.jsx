import React, { useState } from 'react';
import { 
  ArrowLeft, 
  Clock, 
  Play, 
  Pause, 
  RotateCcw, 
  Settings2
} from 'lucide-react';
import AlarmTimePickerModal from './AlarmTimePickerModal';
import { useEsp32 } from '../context/Esp32Context';

export default function TimerAlarmsTab({
  secondsLeft,
  setSecondsLeft,
  configuredDuration = 1500,
  setConfiguredDuration,
  isTimerRunning,
  setIsTimerRunning,
  setTimerLabel,
  onStartTimer,
  onPauseTimer,
  onResetTimer,
  autoSyncOled,
  setAutoSyncOled,
  onOledSyncChange,
  onBackToHome
}) {
  const { sendCommand } = useEsp32();

  // Time Picker Modal for custom hr/min/sec Pomodoro
  const [isTimePickerOpen, setIsTimePickerOpen] = useState(false);

  // Format seconds to HH:MM:SS or MM:SS
  const formatTime = (totalSeconds) => {
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  // Format total set label
  const formatSetLabel = (totalSeconds) => {
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    const parts = [];
    if (hrs > 0) parts.push(`${hrs}h`);
    if (mins > 0 || hrs === 0) parts.push(`${mins}m`);
    if (secs > 0) parts.push(`${secs}s`);
    return parts.join(' ');
  };

  // Circular progress calculations for Pomodoro
  const total = configuredDuration > 0 ? configuredDuration : 1500;
  const progressPercent = Math.min(100, Math.max(0, ((total - secondsLeft) / total) * 100));
  const radius = 68;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (progressPercent / 100) * circumference;

  const handleStartTimer = () => {
    if (onStartTimer) {
      onStartTimer();
      return;
    }
    if (secondsLeft <= 0) {
      setSecondsLeft(configuredDuration);
    }
    setIsTimerRunning(true);
  };

  const handlePauseTimer = () => {
    if (onPauseTimer) {
      onPauseTimer();
      return;
    }
    setIsTimerRunning(false);
    sendCommand({ type: 'timer', active: false });
  };

  const handleResetTimer = () => {
    if (onResetTimer) {
      onResetTimer();
      return;
    }
    setIsTimerRunning(false);
    setSecondsLeft(configuredDuration);
    sendCommand({ type: 'timer', active: false });
  };

  const handleAddMinutes = (mins) => {
    const delta = mins * 60;
    const newSecs = Math.max(0, secondsLeft + delta);
    setSecondsLeft(newSecs);
    if (!isTimerRunning) {
      setConfiguredDuration(newSecs);
    }
  };

  const handleApplyCustomTime = (h, m, s) => {
    const totalSecs = h * 3600 + m * 60 + s;
    const finalSecs = totalSecs > 0 ? totalSecs : 60;
    setConfiguredDuration(finalSecs);
    setSecondsLeft(finalSecs);
    if (setTimerLabel) {
      setTimerLabel(finalSecs === 5 * 60 ? 'BREAK' : 'STUDY FOCUS');
    }
    setIsTimerRunning(false);
    sendCommand({ type: 'timer', active: false });
  };

  const handleSetPreset = (minutes) => {
    const secs = minutes * 60;
    setConfiguredDuration(secs);
    setSecondsLeft(secs);
    if (setTimerLabel) {
      setTimerLabel(minutes === 5 ? 'BREAK' : 'STUDY FOCUS');
    }
    setIsTimerRunning(false);
    sendCommand({ type: 'timer', active: false });
  };

  return (
    <div className="space-y-4 pb-6">
      
      {/* 1. Top Header with Back Button */}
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
              Timer
            </h2>
            <p className="text-[11px] text-slate-500">
              Pomodoro study sessions & custom timer
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 bg-violet-50 text-violet-800 text-xs px-2.5 py-1 rounded-full font-medium border border-violet-200 shrink-0">
          <Clock className="w-3.5 h-3.5 text-violet-600" />
          <span>{isTimerRunning ? 'Timer Active' : 'Idle'}</span>
        </div>
      </div>

      {/* --- POMODORO TIMER --- */}
      <div className="space-y-4">
          
          {/* Main Pomodoro Clock Card */}
          <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs flex flex-col items-center">
            
            {/* Header row with Set Time button */}
            <div className="w-full flex items-center justify-between mb-1">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  Study Focus Timer
                </span>
                <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                  isTimerRunning ? 'bg-emerald-100 text-emerald-700 animate-pulse' : 'bg-slate-100 text-slate-500'
                }`}>
                  {isTimerRunning ? 'In Progress' : 'Ready'}
                </span>
              </div>

              {/* Alarm-style Set Time trigger button */}
              <button
                onClick={() => setIsTimePickerOpen(true)}
                className="flex items-center gap-1 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 px-2.5 py-1 rounded-full border border-slate-200 transition active:scale-95 shadow-2xs"
              >
                <Clock className="w-3.5 h-3.5 text-slate-700" />
                <span>Set Hr : Min : Sec</span>
              </button>
            </div>

            {/* Subtitle with configured duration */}
            <div className="w-full text-left text-[11px] text-slate-400 mb-2">
              Configured: <span className="font-semibold text-slate-700">{formatSetLabel(configuredDuration)}</span>
            </div>

            {/* Circular Progress Ring */}
            <div 
              onClick={() => setIsTimePickerOpen(true)}
              title="Click to set Hours, Minutes, Seconds"
              className="relative w-48 h-48 my-2 flex items-center justify-center cursor-pointer group"
            >
              <svg className="w-full h-full transform -rotate-90" viewBox="0 0 160 160">
                <circle
                  cx="80"
                  cy="80"
                  r={radius}
                  stroke="currentColor"
                  strokeWidth="12"
                  className="text-slate-100 group-hover:text-slate-200 transition-colors"
                  fill="transparent"
                />
                <circle
                  cx="80"
                  cy="80"
                  r={radius}
                  stroke="currentColor"
                  strokeWidth="12"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                  strokeLinecap="round"
                  className="text-slate-900 transition-all duration-300"
                  fill="transparent"
                />
              </svg>

              {/* Center text: HH:MM:SS or MM:SS */}
              <div className="absolute flex flex-col items-center justify-center text-center px-2">
                <span className={`font-extrabold text-slate-900 font-mono tracking-tight transition-transform group-hover:scale-105 ${
                  secondsLeft >= 3600 ? 'text-2xl sm:text-3xl' : 'text-3xl sm:text-4xl'
                }`}>
                  {formatTime(secondsLeft)}
                </span>
                <span className="text-[10px] font-semibold text-slate-400 mt-1 uppercase tracking-wider flex items-center gap-1">
                  <span>{isTimerRunning ? 'Deep Focus' : 'Tap to adjust'}</span>
                  <Settings2 className="w-3 h-3 text-slate-400" />
                </span>
              </div>
            </div>

            {/* Quick Adjustments Steppers */}
            <div className="flex items-center justify-center gap-2 my-2 text-xs">
              <button
                onClick={() => handleAddMinutes(-5)}
                disabled={secondsLeft <= 300}
                className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-700 font-mono text-[11px] font-medium border border-slate-200 transition active:scale-95"
              >
                -5m
              </button>
              <button
                onClick={() => handleAddMinutes(-1)}
                disabled={secondsLeft <= 60}
                className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-700 font-mono text-[11px] font-medium border border-slate-200 transition active:scale-95"
              >
                -1m
              </button>
              <button
                onClick={() => handleAddMinutes(1)}
                className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-mono text-[11px] font-medium border border-slate-200 transition active:scale-95"
              >
                +1m
              </button>
              <button
                onClick={() => handleAddMinutes(5)}
                className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-mono text-[11px] font-medium border border-slate-200 transition active:scale-95"
              >
                +5m
              </button>
            </div>

            {/* Quick Preset Buttons */}
            <div className="grid grid-cols-4 gap-2 w-full my-2">
              <button
                onClick={() => handleSetPreset(15)}
                className={`py-1.5 px-1 rounded-xl text-[11px] font-semibold border transition active:scale-95 text-center ${
                  configuredDuration === 15 * 60
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                15m Sprint
              </button>
              <button
                onClick={() => handleSetPreset(25)}
                className={`py-1.5 px-1 rounded-xl text-[11px] font-semibold border transition active:scale-95 text-center ${
                  configuredDuration === 25 * 60
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                25m Focus
              </button>
              <button
                onClick={() => handleSetPreset(50)}
                className={`py-1.5 px-1 rounded-xl text-[11px] font-semibold border transition active:scale-95 text-center ${
                  configuredDuration === 50 * 60
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                50m Deep
              </button>
              <button
                onClick={() => handleSetPreset(5)}
                className={`py-1.5 px-1 rounded-xl text-[11px] font-semibold border transition active:scale-95 text-center ${
                  configuredDuration === 5 * 60
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                5m Break
              </button>
            </div>

            {/* Start / Pause / Reset Actions */}
            <div className="flex items-center justify-center gap-2.5 w-full mt-2">
              <button
                onClick={handleStartTimer}
                className={`flex-1 py-2.5 px-4 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition active:scale-95 shadow-xs ${
                  isTimerRunning
                    ? 'bg-slate-900 text-white border border-slate-900 ring-2 ring-slate-900/20'
                    : 'bg-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Start</span>
              </button>

              <button
                onClick={handlePauseTimer}
                className={`flex-1 py-2.5 px-4 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition active:scale-95 shadow-xs ${
                  !isTimerRunning && secondsLeft < configuredDuration
                    ? 'bg-amber-100 text-amber-800 border border-amber-300'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Pause className="w-3.5 h-3.5 fill-current" />
                <span>Pause</span>
              </button>

              <button
                onClick={handleResetTimer}
                className="flex-1 py-2.5 px-4 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 transition active:scale-95 shadow-xs"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            </div>

          </div>

          {/* Auto-sync OLED Eyes Toggle Card */}
          <div className="rounded-3xl bg-white p-4.5 border border-slate-200/80 shadow-xs flex items-center justify-between">
            <div className="pr-3">
              <label 
                htmlFor="auto-sync-oled-tab"
                className="text-xs font-bold text-slate-800 block cursor-pointer"
              >
                Auto-sync OLED eyes to Pomodoro phase
              </label>
              <span className="text-[11px] text-slate-400 block mt-0.5">
                Eyes change to Focus during work and Cheerful on break
              </span>
            </div>

            <button
              id="auto-sync-oled-tab"
              role="switch"
              aria-checked={autoSyncOled}
              onClick={() => {
                const next = !autoSyncOled;
                setAutoSyncOled(next);
                if (onOledSyncChange) onOledSyncChange(next);
              }}
              className={`w-12 h-6.5 rounded-full transition-colors duration-200 relative shrink-0 p-0.5 focus:outline-none ${
                autoSyncOled ? 'bg-emerald-500' : 'bg-slate-300'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white shadow-md transform transition-transform duration-200 ${
                  autoSyncOled ? 'translate-x-5.5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

        </div>

      {/* Custom Hr/Min/Sec Time Picker Modal for Pomodoro */}
      <AlarmTimePickerModal
        isOpen={isTimePickerOpen}
        onClose={() => setIsTimePickerOpen(false)}
        currentSeconds={configuredDuration}
        onApplyTime={handleApplyCustomTime}
      />

    </div>
  );
}
