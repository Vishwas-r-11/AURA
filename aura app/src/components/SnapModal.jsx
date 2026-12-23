import React, { useState } from 'react';
import { X, Sparkles, Volume2, Save, Send, Check, Loader2 } from 'lucide-react';
import GlassModal from './GlassModal';

export default function SnapModal({ isOpen, onClose, onSaveToLogs, cameraFrame }) {
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [saved, setSaved] = useState(false);

  const handleSpeak = () => {
    setSpeaking(true);
    setTimeout(() => setSpeaking(false), 2500);
  };

  const handleSave = async () => {
    setSaved(true);
    try {
      await fetch('/api/chat-history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sender: 'aura',
          message: 'Integral solution: ∫ x·e^x dx = e^x(x - 1) + C (Derived via Integration by Parts)',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        }),
      });
    } catch (e) {
      console.error('Failed to save to SQLite:', e);
    }
    if (onSaveToLogs) {
      onSaveToLogs();
    }
  };

  return (
    <GlassModal isOpen={isOpen} onClose={onClose} align="sheet" containerClassName="w-full max-w-md">
      <div className="w-full bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200/80 shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">AI Vision OCR Assistant</h3>
              <p className="text-[11px] text-slate-500">Multimodal Math & Science Solver</p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Content */}
        <div className="p-5 overflow-y-auto space-y-4 no-scrollbar">
          {/* Captured snapshot thumbnail with OCR overlay */}
          <div className="relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-900">
            <img
              src={cameraFrame || '/math_log.jpg'}
              alt="Scanned Notes"
              className="w-full h-40 object-cover"
            />
            <div className="absolute top-2 left-2 bg-black/70 backdrop-blur-md px-2 py-0.5 rounded text-[10px] font-mono text-emerald-400">
              FRAME #4829 • SCANNED
            </div>
          </div>

          {/* Extracted query */}
          <div className="bg-slate-50 rounded-2xl p-3.5 border border-slate-200/80">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
              Extracted Problem
            </span>
            <p className="font-bold text-slate-900 text-sm">
              How do I integrate ∫ x·e^x dx?
            </p>
          </div>

          {/* AI Step-by-Step Solution */}
          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                Solution Breakdown
              </span>
              <span className="text-[10px] bg-slate-900 text-white px-2.5 py-0.5 rounded-full font-medium">
                #Calculus
              </span>
            </div>

            <div className="space-y-2 text-xs text-slate-700 leading-relaxed">
              <p className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 font-mono text-[11px]">
                <strong className="text-slate-900 font-sans block mb-0.5">1. Formula:</strong>
                ∫ u dv = u·v - ∫ v du (Integration by Parts)
              </p>
              <p className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 font-mono text-[11px]">
                <strong className="text-slate-900 font-sans block mb-0.5">2. Assignments:</strong>
                Let u = x ⇒ du = dx<br />
                Let dv = e^x dx ⇒ v = e^x
              </p>
              <p className="bg-emerald-50 p-2.5 rounded-xl border border-emerald-100 text-emerald-900 font-mono text-[11px]">
                <strong className="text-emerald-950 font-sans block mb-0.5">3. Final Result:</strong>
                = x·e^x - ∫ e^x dx = x·e^x - e^x + C<br />
                = e^x(x - 1) + C
              </p>
            </div>
          </div>

          {/* Actions */}
          <div className="space-y-2 pt-1">
            <button
              onClick={handleSpeak}
              className={`w-full py-3 px-4 rounded-full text-xs font-semibold flex items-center justify-center gap-2 transition active:scale-[0.98] ${
                speaking
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-900 hover:bg-slate-800 text-white'
              }`}
            >
              <Volume2 className="w-4 h-4" />
              <span>{speaking ? 'Speaking via Robot Speaker...' : 'Speak Solution via Robot Speaker'}</span>
            </button>

            <button
              onClick={handleSave}
              className={`w-full py-3 px-4 rounded-full text-xs font-semibold flex items-center justify-center gap-2 border transition active:scale-[0.98] ${
                saved
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {saved ? (
                <>
                  <Check className="w-4 h-4 text-emerald-600" />
                  <span>Saved to Study Logs!</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4 text-slate-600" />
                  <span>Save to Study Logs</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </GlassModal>
  );
}
