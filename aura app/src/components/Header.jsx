import React from 'react';
import { Settings, Bot, ArrowLeft } from 'lucide-react';

export default function Header({ 
  onOpenSettings, 
  isOnline = true, 
  statusLabel,
  showBack = false, 
  onBackToHome 
}) {
  return (
    <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-slate-200/80 px-4 py-3 flex items-center justify-between shadow-xs">
      {/* Left indicator / Robot icon or Back button */}
      <div className="flex items-center gap-2">
        {showBack ? (
          <button
            onClick={onBackToHome}
            aria-label="Back to Dashboard"
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 border border-slate-200 flex items-center justify-center text-slate-700 transition active:scale-95 shadow-2xs"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
        ) : (
          <div className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700">
            <Bot className="w-4 h-4 text-slate-800" />
          </div>
        )}
      </div>

      {/* Center Title and Status */}
      <div className="flex flex-col items-center">
        <h1 className="text-base font-extrabold uppercase tracking-widest text-slate-900 leading-tight">
          A.U.R.A
        </h1>
        <div className="flex items-center gap-1.5 mt-0.5">
          <span className="relative flex h-2 w-2">
            {isOnline && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            )}
            <span className={`relative inline-flex rounded-full h-2 w-2 ${isOnline ? 'bg-emerald-500' : 'bg-rose-500'}`}></span>
          </span>
          <span className="text-[11px] font-medium text-slate-500">
            {statusLabel || (isOnline ? 'Online' : 'Offline')}
          </span>
        </div>
      </div>

      {/* Right Settings Gear Icon */}
      <button
        onClick={onOpenSettings}
        aria-label="Settings"
        className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 border border-slate-200 flex items-center justify-center text-slate-700 transition-colors active:scale-95"
      >
        <Settings className="w-4 h-4 text-slate-700" />
      </button>
    </header>
  );
}
