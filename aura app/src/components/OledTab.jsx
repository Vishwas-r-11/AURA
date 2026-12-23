import React, { useState, useEffect } from 'react';
import { ArrowLeft, Sparkles, Send, Palette, Type, Maximize } from 'lucide-react';

const EXPRESSION_FACES = {
  Focus: {
    face: 'O  _  O',
    desc: 'Deep attention mode with wide sensor scan',
  },
  Cheerful: {
    face: '^  _  ^',
    desc: 'Friendly student encouragement mode',
  },
  'Sleep/Rest': {
    face: '-  _  -',
    desc: 'Low power sleep state with battery conservation',
  },
  'Quick Blink': {
    face: '>  _  <',
    desc: 'Double micro-blink acknowledgement signal',
  },
};

const FONT_CLASSES = {
  'Classic Monospace': 'font-oled-mono',
  'Modern Sans': 'font-oled-sans',
  'Book Serif': 'font-oled-serif',
  'Cyber Bold': 'font-oled-cyber',
};

const SCALE_CLASSES = {
  '1x': {
    face: 'text-3xl sm:text-4xl tracking-widest',
    sub: 'text-[10px] tracking-widest',
  },
  '2x': {
    face: 'text-4xl sm:text-5xl tracking-widest',
    sub: 'text-xs tracking-wider',
  },
  '3x': {
    face: 'text-5xl sm:text-6xl tracking-widest',
    sub: 'text-sm tracking-wide',
  },
};

const OLED_MOOD_MAP = {
  Focus: 'default',
  Cheerful: 'happy',
  'Sleep/Rest': 'sleep',
  'Quick Blink': 'tired',
};

export default function OledTab({ 
  currentExpression = 'Focus', 
  setExternalExpression,
  onBackToHome,
  sendEsp32Command
}) {
  const [expression, setExpression] = useState(currentExpression);
  const [fontFamily, setFontFamily] = useState('Classic Monospace');
  const [fontScale, setFontScale] = useState('1x');
  const [customText, setCustomText] = useState('');
  const [displayCustom, setDisplayCustom] = useState(false);
  const [isBlinking, setIsBlinking] = useState(false);
  const [underglowTheme, setUnderglowTheme] = useState('cyan');

  // Sync if parent updates and transmit oled_mood to ESP32-S3
  const handleExpressionSelect = (expr) => {
    setExpression(expr);
    setDisplayCustom(false);
    if (setExternalExpression) {
      setExternalExpression(expr);
    }
    if (sendEsp32Command) {
      sendEsp32Command({
        type: 'oled_mood',
        mood: OLED_MOOD_MAP[expr] || 'default',
      });
    }
  };

  // Blink animation for Quick Blink
  useEffect(() => {
    if (expression === 'Quick Blink') {
      const interval = setInterval(() => {
        setIsBlinking((prev) => !prev);
      }, 700);
      return () => clearInterval(interval);
    } else {
      setIsBlinking(false);
    }
  }, [expression]);

  const activeFace = isBlinking
    ? '-  _  -'
    : displayCustom && customText
    ? customText
    : EXPRESSION_FACES[expression]?.face || 'O  _  O';

  const fontClass = FONT_CLASSES[fontFamily] || 'font-oled-mono';
  const scaleClass = SCALE_CLASSES[fontScale] || SCALE_CLASSES['1x'];

  const expressionsList = ['Focus', 'Cheerful', 'Sleep/Rest', 'Quick Blink'];
  const fontFamiliesList = ['Classic Monospace', 'Modern Sans', 'Book Serif', 'Cyber Bold'];
  const fontScalesList = ['1x', '2x', '3x'];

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
              Display & OLED Theme
            </h2>
            <p className="text-[11px] text-slate-500">
              Hardware 0.96" SSD1306 I2C Matrix (128×64 px)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 bg-cyan-50 text-cyan-700 text-xs px-2.5 py-1 rounded-full font-medium border border-cyan-200 shrink-0">
          <Sparkles className="w-3.5 h-3.5 text-cyan-600" />
          <span>Cyan OLED</span>
        </div>
      </div>

      {/* 1. Display Preview: Wide, black rounded rectangle (Stacked Section) */}
      <div className="relative rounded-3xl bg-black p-6 border-4 border-slate-800 shadow-2xl overflow-hidden flex flex-col items-center justify-center min-h-[170px]">
        {/* Subtle OLED scanline texture */}
        <div 
          className="absolute inset-0 opacity-10 pointer-events-none"
          style={{
            backgroundImage: 'repeating-linear-gradient(0deg, #00ffff, #00ffff 1px, transparent 1px, transparent 3px)',
            backgroundSize: '100% 3px',
          }}
        ></div>

        {/* OLED Screen frame details */}
        <div className="absolute top-2.5 left-3.5 flex items-center gap-1.5 text-[9px] font-mono text-cyan-500/70">
          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping"></span>
          <span>SSD1306 • 3.3V</span>
        </div>

        <div className="absolute top-2.5 right-3.5 text-[9px] font-mono text-slate-500">
          I2C: 0x3C
        </div>

        {/* Cyan digital face */}
        <div className="flex flex-col items-center justify-center z-10 py-2">
          <div
            className={`text-cyan-400 glow-cyan font-bold transition-all duration-300 select-none ${fontClass} ${scaleClass.face}`}
          >
            {activeFace}
          </div>

          {/* Subtitle text: OLED 128x64 Minimal Digital */}
          <div
            className={`text-cyan-500/80 uppercase mt-2.5 transition-all select-none font-semibold ${fontClass} ${scaleClass.sub}`}
          >
            OLED 128x64 Minimal Digital
          </div>
        </div>

        {/* Bottom subtle specs */}
        <div className="absolute bottom-2 left-0 right-0 flex justify-center text-[9px] font-mono text-slate-600">
          <span>PIXELS: 8,192 • MONOCHROME CYAN</span>
        </div>
      </div>

      {/* 2. Preset Expressions (Stacked One Below the Other) */}
      <div className="bg-white rounded-3xl p-4.5 border border-slate-200/90 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <label className="text-xs font-bold uppercase tracking-wider text-slate-700">
            Preset Facial Expressions
          </label>
          <span className="text-[11px] text-slate-400 font-mono">
            Active: <strong className="text-slate-900">{expression}</strong>
          </span>
        </div>

        {/* Stacked expression buttons */}
        <div className="space-y-2">
          {expressionsList.map((expr) => {
            const isActive = expression === expr && !displayCustom;
            const data = EXPRESSION_FACES[expr];
            return (
              <button
                key={expr}
                onClick={() => handleExpressionSelect(expr)}
                className={`w-full py-3 px-4 rounded-2xl text-xs font-semibold transition-all active:scale-[0.98] shadow-xs flex items-center justify-between text-left ${
                  isActive
                    ? 'bg-slate-900 text-white border border-slate-900 shadow-sm'
                    : 'bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                <div>
                  <span className="font-bold text-sm block">{expr}</span>
                  <span className={`text-[11px] block mt-0.5 ${isActive ? 'text-slate-300' : 'text-slate-400'}`}>
                    {data.desc}
                  </span>
                </div>
                <span className={`font-mono font-bold text-base px-3 py-1 rounded-xl ${
                  isActive ? 'bg-slate-800 text-cyan-300' : 'bg-white text-slate-800 border border-slate-200'
                }`}>
                  {data.face}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Font Family Selection (Stacked One Below the Other) */}
      <div className="bg-white rounded-3xl p-4.5 border border-slate-200/90 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <label className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <Type className="w-4 h-4 text-slate-600" />
            <span>Font Family Typography</span>
          </label>
          <span className="text-[11px] text-slate-400 font-mono">
            {fontFamily}
          </span>
        </div>

        {/* Stacked font selection cards */}
        <div className="space-y-2">
          {fontFamiliesList.map((font) => {
            const isActive = fontFamily === font;
            return (
              <button
                key={font}
                onClick={() => setFontFamily(font)}
                className={`w-full py-2.5 px-4 rounded-2xl text-xs font-semibold transition-all active:scale-[0.98] shadow-xs flex items-center justify-between ${
                  isActive
                    ? 'bg-slate-900 text-white border border-slate-900'
                    : 'bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span className="font-medium">{font}</span>
                <span className={`font-mono text-xs ${FONT_CLASSES[font]} ${isActive ? 'text-cyan-300' : 'text-slate-600'}`}>
                  AaBb 128x64
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 4. Font Scale (Stacked Section) */}
      <div className="bg-white rounded-3xl p-4.5 border border-slate-200/90 shadow-xs flex items-center justify-between">
        <div>
          <label className="text-xs font-bold uppercase tracking-wider text-slate-700 block">
            Font Scale
          </label>
          <span className="text-[11px] text-slate-400">
            Pixel zoom magnification
          </span>
        </div>

        {/* Row of circular buttons */}
        <div className="flex items-center gap-2.5">
          {fontScalesList.map((scale) => {
            const isActive = fontScale === scale;
            return (
              <button
                key={scale}
                onClick={() => setFontScale(scale)}
                className={`w-10 h-10 rounded-full text-xs font-bold transition-all active:scale-90 flex items-center justify-center ${
                  isActive
                    ? 'bg-slate-900 text-white shadow-xs ring-2 ring-slate-900 ring-offset-2'
                    : 'bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                {scale}
              </button>
            );
          })}
        </div>
      </div>

      {/* 5. Custom Display Message Transmitter (Stacked Section) */}
      <div className="bg-white rounded-3xl p-4.5 border border-slate-200/90 shadow-xs space-y-2.5">
        <label className="text-xs font-bold uppercase tracking-wider text-slate-700 block">
          Custom Display Message
        </label>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
            placeholder="Type text, e.g. STUDY HARD!"
            maxLength={18}
            className="flex-1 bg-slate-50 border border-slate-200 text-slate-900 text-xs rounded-full px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
          <button
            onClick={() => {
              const trimmed = customText.trim();
              if (trimmed) {
                setDisplayCustom(true);
                if (sendEsp32Command) {
                  sendEsp32Command({ type: 'oled_text', text: trimmed });
                }
              }
            }}
            disabled={!customText.trim()}
            className="bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-full px-4 py-2.5 text-xs font-semibold flex items-center gap-1.5 transition active:scale-95 shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send</span>
          </button>
        </div>
      </div>

    </div>
  );
}
