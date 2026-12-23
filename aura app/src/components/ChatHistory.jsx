import React, { useState, useEffect, useRef } from 'react';
import { 
  ArrowLeft, 
  Send, 
  Bot, 
  Trash2, 
  RefreshCw,
  Mic,
  Camera,
  Sparkles
} from 'lucide-react';
import { useEsp32 } from '../context/Esp32Context';

export default function ChatHistory({ onBackToHome }) {
  const {
    chatMessages: messages,
    setChatMessages: setMessages,
    isConnected: isEsp32Connected,
    esp32Status,
    sendCommand: sendEsp32Command,
    refreshChatHistory,
  } = useEsp32();

  const [inputText, setInputText] = useState('');
  const [useCamera, setUseCamera] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isPendingAsk, setIsPendingAsk] = useState(false);
  const [isListeningTrigger, setIsListeningTrigger] = useState(false);
  const messagesEndRef = useRef(null);

  const isThinking =
    isPendingAsk ||
    esp32Status?.state === 'thinking' ||
    esp32Status?.state === 'listening';

  // Auto-scroll to bottom of messages
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isThinking]);

  // Clear local pending spinner when ESP32 finishes or new transcript arrives
  useEffect(() => {
    if (esp32Status?.state === 'idle' || esp32Status?.state === 'speaking') {
      setIsPendingAsk(false);
    }
  }, [esp32Status?.state, messages.length]);

  // Fetch chat history from SQLite database on load
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await refreshChatHistory();
      if (!cancelled) {
        setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshChatHistory]);

  // Submit question -> send {"type":"ask","prompt":"<text>"} (plus camera flag if Use Camera is on) to ESP32-S3
  const handleSendMessage = (e) => {
    e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed) return;

    setInputText('');

    if (sendEsp32Command && isEsp32Connected) {
      setIsPendingAsk(true);
      sendEsp32Command({
        type: 'ask',
        prompt: trimmed,
        ...(useCamera ? { camera: true } : {}),
      });
    } else {
      console.warn('ESP32-S3 WebSocket is not connected. Connect on Home screen first.');
    }
  };

  // Click Mic/Listen button -> send {"type":"trigger_listen"} to ESP32-S3
  const handleTriggerListen = () => {
    setIsListeningTrigger(true);
    if (sendEsp32Command) {
      sendEsp32Command({ type: 'trigger_listen' });
    }
    setTimeout(() => setIsListeningTrigger(false), 600);
  };

  // Clear History button -> clear SQLite chat_history table and send {"type":"clear_history"} to ESP32-S3
  const handleClearHistory = async () => {
    if (!window.confirm('Clear all chat history from SQLite database?')) return;
    try {
      await fetch('/api/chat-history', { method: 'DELETE' });
      setMessages([]);
      if (sendEsp32Command) {
        sendEsp32Command({ type: 'clear_history' });
      }
    } catch (err) {
      console.error('Failed to clear chat history:', err);
    }
  };

  return (
    <div className="flex flex-col h-[calc(100vh-80px)] sm:h-[760px] max-w-md mx-auto">
      
      {/* Top Header Bar */}
      <div className="flex items-center justify-between pb-3 border-b border-slate-200/80 shrink-0">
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
              Chat History
            </h2>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className={`w-1.5 h-1.5 rounded-full ${
                isEsp32Connected ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'
              }`} />
              <p className="text-[10px] text-slate-500 font-mono">
                {isEsp32Connected ? `ESP32-S3 Live (${esp32Status?.state || 'idle'})` : 'Offline / Not Connected'}
              </p>
            </div>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setUseCamera(!useCamera)}
            aria-pressed={useCamera}
            className={`flex items-center gap-1 text-[10px] font-bold px-2.5 py-1.5 rounded-full transition active:scale-95 shadow-xs border ${
              useCamera
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
            title="Include ESP32 Camera for next question"
          >
            <Camera className="w-3 h-3" />
            <span>{useCamera ? 'Camera On' : 'Use Camera'}</span>
          </button>

          <button
            type="button"
            onClick={handleTriggerListen}
            disabled={isListeningTrigger}
            className="flex items-center gap-1 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-[10px] font-bold px-2.5 py-1.5 rounded-full transition active:scale-95 shadow-xs"
            title="Trigger ESP32-S3 Mic Listen"
          >
            <Mic className="w-3 h-3 text-cyan-400" />
            <span>{esp32Status?.state === 'listening' ? 'Listening...' : 'Listen'}</span>
          </button>

          <button
            type="button"
            onClick={handleClearHistory}
            className="w-7 h-7 rounded-full bg-slate-100 hover:bg-rose-50 hover:text-rose-600 text-slate-500 flex items-center justify-center transition"
            title="Clear SQLite History"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Messages Scrollable Area */}
      <div className="flex-1 overflow-y-auto py-4 space-y-3 px-1 no-scrollbar">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center h-48 space-y-2 text-slate-400">
            <RefreshCw className="w-5 h-5 animate-spin text-slate-500" />
            <p className="text-xs font-medium">Fetching chat history from SQLite...</p>
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-56 text-center bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs">
            <div className="w-10 h-10 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400 mb-2">
              <Bot className="w-5 h-5" />
            </div>
            <p className="text-xs font-bold text-slate-800">No chat history</p>
            <p className="text-[11px] text-slate-400 mt-1 max-w-xs">
              Send a prompt below or speak to Aura via ESP32-S3 WebSockets.
            </p>
          </div>
        ) : (
          messages.map((item, idx) => {
            const isUser = item.sender === 'user';

            return (
              <div
                key={item.id || idx}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                {/* Chat Bubble: Displays cleanly JUST the message text and timestamps */}
                <div
                  className={`max-w-[85%] px-4 py-2.5 shadow-xs transition-all ${
                    isUser
                      ? 'bg-slate-900 text-white rounded-2xl rounded-tr-xs'
                      : 'bg-white text-slate-900 border border-slate-200/90 rounded-2xl rounded-tl-xs'
                  }`}
                >
                  {/* Message Text */}
                  <p className={`text-xs sm:text-[13px] leading-relaxed whitespace-pre-wrap break-words ${
                    isUser ? 'text-slate-100' : 'text-slate-800'
                  }`}>
                    {item.message}
                  </p>

                  {/* Timestamp */}
                  <span
                    className={`text-[9px] font-mono block mt-1 tracking-tight ${
                      isUser ? 'text-slate-400 text-right' : 'text-slate-400 text-left'
                    }`}
                  >
                    {item.timestamp}
                  </span>
                </div>
              </div>
            );
          })
        )}

        {/* Animated Thinking Indicator for Aura Response */}
        {isThinking && (
          <div className="flex flex-col items-start animate-in fade-in duration-150">
            <div className="bg-white border border-slate-200/90 rounded-2xl rounded-tl-xs px-4 py-2.5 shadow-xs flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-cyan-500 animate-spin" />
              <span className="text-xs text-slate-500 font-medium">
                {esp32Status?.state === 'listening' ? 'A.U.R.A is listening...' : 'A.U.R.A is thinking...'}
              </span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Bottom Message Input Bar */}
      <form
        onSubmit={handleSendMessage}
        className="pt-2 pb-1 shrink-0 relative flex items-center gap-2"
      >
        <div className="relative flex-1">
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={
              useCamera
                ? 'Ask Aura about what she sees...'
                : 'Type a message to A.U.R.A...'
            }
            className="w-full bg-white border border-slate-200 text-slate-900 text-xs rounded-2xl pl-4 pr-11 py-3 focus:outline-none focus:ring-2 focus:ring-slate-900 shadow-xs"
          />
          <button
            type="submit"
            disabled={!inputText.trim()}
            className="w-8 h-8 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center justify-center transition active:scale-95 shadow-sm"
            title="Send Message"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </div>
      </form>

    </div>
  );
}
