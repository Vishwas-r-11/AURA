import React, { useState } from 'react';
import { X, Clock, ChevronUp, ChevronDown, Bell, Check, Sparkles } from 'lucide-react';
import GlassModal from './GlassModal';

function AlarmTimePickerContent({ onClose, currentSeconds, onApplyTime }) {
  // Initialize from current total seconds
  const initialHrs = Math.floor(currentSeconds / 3600);
  const initialMins = Math.floor((currentSeconds % 3600) / 60);
  const initialSecs = currentSeconds % 60;

  const [hours, setHours] = useState(initialHrs);
  const [minutes, setMinutes] = useState(initialMins);
  const [seconds, setSeconds] = useState(initialSecs);
  const [alarmChime, setAlarmChime] = useState(true);

  // Stepper handlers with boundary wrapping
  const changeHours = (delta) => {
    setHours((prev) => {
      let next = prev + delta;
      if (next > 23) next = 0;
      if (next < 0) next = 23;
      return next;
    });
  };

  const changeMinutes = (delta) => {
    setMinutes((prev) => {
      let next = prev + delta;
      if (next > 59) next = 0;
      if (next < 0) next = 59;
      return next;
    });
  };

  const changeSeconds = (delta) => {
    setSeconds((prev) => {
      let next = prev + delta;
      if (next > 59) next = 0;
      if (next < 0) next = 59;
      return next;
    });
  };

  // Preset quick selections
  const applyPreset = (h, m, s) => {
    setHours(h);
    setMinutes(m);
    setSeconds(s);
  };

  const handleApply = () => {
    const total = hours * 3600 + minutes * 60 + seconds;
    if (total === 0) {
      // Default fallback to 1 min if user set 00:00:00
      onApplyTime(0, 1, 0);
    } else {
      onApplyTime(hours, minutes, seconds);
    }
    onClose();
  };

  const presets = [
    { label: '5 min Break', h: 0, m: 5, s: 0 },
    { label: '15 min Rest', h: 0, m: 15, s: 0 },
    { label: '25 min Pomodoro', h: 0, m: 25, s: 0 },
    { label: '45 min Study', h: 0, m: 45, s: 0 },
    { label: '1 hr Deep Work', h: 1, m: 0, s: 0 },
    { label: '1 hr 30m Exam', h: 1, m: 30, s: 0 },
  ];

  return (
      <div className="w-full bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200/80 shadow-xl overflow-hidden flex flex-col max-h-[92vh]">
        
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center shadow-xs">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Set Timer & Alarm</h3>
              <p className="text-[11px] text-slate-500">Configure Hours, Minutes & Seconds</p>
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
        <div className="p-5 overflow-y-auto space-y-5 no-scrollbar">
          
          {/* Alarm Clock Style Wheels / Steppers */}
          <div className="bg-slate-900 rounded-3xl p-5 text-white shadow-inner border border-slate-800">
            <div className="text-center text-[10px] font-mono uppercase tracking-widest text-slate-400 mb-3">
              Timer Duration Picker
            </div>

            <div className="flex items-center justify-center gap-3 sm:gap-4 select-none">
              
              {/* HOURS COLUMN */}
              <div className="flex flex-col items-center">
                <button
                  onClick={() => changeHours(1)}
                  className="w-11 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-300 transition active:scale-90"
                  aria-label="Increase Hours"
                >
                  <ChevronUp className="w-5 h-5" />
                </button>

                <div className="my-2 flex flex-col items-center justify-center w-16 h-16 rounded-2xl bg-slate-950 border border-slate-800">
                  <span className="text-2xl sm:text-3xl font-extrabold font-mono text-emerald-400">
                    {String(hours).padStart(2, '0')}
                  </span>
                  <span className="text-[9px] uppercase tracking-wider text-slate-400 font-semibold">
                    Hours
                  </span>
                </div>

                <button
                  onClick={() => changeHours(-1)}
                  className="w-11 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-300 transition active:scale-90"
                  aria-label="Decrease Hours"
                >
                  <ChevronDown className="w-5 h-5" />
                </button>
              </div>

              {/* Colon Separator */}
              <span className="text-2xl font-bold font-mono text-slate-600 self-center mb-4">:</span>

              {/* MINUTES COLUMN */}
              <div className="flex flex-col items-center">
                <button
                  onClick={() => changeMinutes(1)}
                  className="w-11 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-300 transition active:scale-90"
                  aria-label="Increase Minutes"
                >
                  <ChevronUp className="w-5 h-5" />
                </button>

                <div className="my-2 flex flex-col items-center justify-center w-16 h-16 rounded-2xl bg-slate-950 border border-slate-800">
                  <span className="text-2xl sm:text-3xl font-extrabold font-mono text-white">
                    {String(minutes).padStart(2, '0')}
                  </span>
                  <span className="text-[9px] uppercase tracking-wider text-slate-400 font-semibold">
                    Minutes
                  </span>
                </div>

                <button
                  onClick={() => changeMinutes(-1)}
                  className="w-11 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-300 transition active:scale-90"
                  aria-label="Decrease Minutes"
                >
                  <ChevronDown className="w-5 h-5" />
                </button>
              </div>

              {/* Colon Separator */}
              <span className="text-2xl font-bold font-mono text-slate-600 self-center mb-4">:</span>

              {/* SECONDS COLUMN */}
              <div className="flex flex-col items-center">
                <button
                  onClick={() => changeSeconds(5)}
                  className="w-11 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-300 transition active:scale-90"
                  aria-label="Increase Seconds"
                >
                  <ChevronUp className="w-5 h-5" />
                </button>

                <div className="my-2 flex flex-col items-center justify-center w-16 h-16 rounded-2xl bg-slate-950 border border-slate-800">
                  <span className="text-2xl sm:text-3xl font-extrabold font-mono text-emerald-400">
                    {String(seconds).padStart(2, '0')}
                  </span>
                  <span className="text-[9px] uppercase tracking-wider text-slate-400 font-semibold">
                    Seconds
                  </span>
                </div>

                <button
                  onClick={() => changeSeconds(-5)}
                  className="w-11 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-300 transition active:scale-90"
                  aria-label="Decrease Seconds"
                >
                  <ChevronDown className="w-5 h-5" />
                </button>
              </div>

            </div>

            {/* Total Duration Readout */}
            <div className="text-center mt-3 pt-3 border-t border-slate-800/80 text-xs font-mono text-slate-400">
              Total Set Time:{' '}
              <span className="font-bold text-white">
                {hours > 0 ? `${hours}h ` : ''}{minutes}m {seconds}s
              </span>
            </div>
          </div>

          {/* Quick Presets Section */}
          <div className="space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600 block">
              Quick Timer Presets
            </span>
            <div className="grid grid-cols-3 gap-2">
              {presets.map((p) => {
                const isSelected = hours === p.h && minutes === p.m && seconds === p.s;
                return (
                  <button
                    key={p.label}
                    onClick={() => applyPreset(p.h, p.m, p.s)}
                    className={`py-2 px-2.5 rounded-xl text-[11px] font-semibold transition active:scale-95 text-center ${
                      isSelected
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Alarm Chime Toggle */}
          <div className="rounded-2xl bg-slate-50 p-3.5 border border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-700">
                <Bell className="w-4 h-4 text-emerald-600" />
              </div>
              <div>
                <span className="text-xs font-bold text-slate-900 block">Robot Speaker Alarm</span>
                <span className="text-[10px] text-slate-500">Play chime when session completes</span>
              </div>
            </div>

            <button
              onClick={() => setAlarmChime(!alarmChime)}
              className={`w-11 h-6 rounded-full transition-colors duration-200 relative shrink-0 p-0.5 ${
                alarmChime ? 'bg-emerald-500' : 'bg-slate-300'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white shadow transform transition-transform duration-200 ${
                  alarmChime ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2.5 pt-1">
            <button
              onClick={handleApply}
              className="flex-1 bg-slate-900 hover:bg-slate-800 text-white rounded-full py-3 text-xs font-bold shadow-md transition active:scale-[0.98] flex items-center justify-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>Apply & Set Timer</span>
            </button>

            <button
              onClick={onClose}
              className="py-3 px-5 rounded-full text-xs font-semibold bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 transition active:scale-[0.98]"
            >
              Cancel
            </button>
          </div>
        </div>

      </div>
  );
}

export default function AlarmTimePickerModal({
  isOpen,
  onClose,
  currentSeconds,
  onApplyTime,
}) {
  return (
    <GlassModal isOpen={isOpen} onClose={onClose} align="sheet" containerClassName="w-full max-w-md">
      <AlarmTimePickerContent
        onClose={onClose}
        currentSeconds={currentSeconds}
        onApplyTime={onApplyTime}
      />
    </GlassModal>
  );
}
