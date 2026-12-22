import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircle, MessageSquare, Mic, MicOff, Phone, Send, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import { buildWhatsAppLink, formatRs } from '../lib/installment';
import type { Product, ShopSettings } from '../types/store';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  products?: Product[];
}

interface ChatWidgetProps {
  customerId?: string;
  authToken?: string | null;
  settings: ShopSettings;
  onSelectProduct: (product: Product) => void;
  onOpenFaq: () => void;
}

type SpeechRecognitionCtor = new () => {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export const ChatWidget: React.FC<ChatWidgetProps> = ({
  customerId,
  authToken,
  settings,
  onSelectProduct,
  onOpenFaq,
}) => {
  const [open, setOpen] = useState(false);
  const [hasMounted, setHasMounted] = useState(false);
  const [sessionId, setSessionId] = useState('sess-pending');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: settings.ai.chatbotGreeting,
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [voiceLang, setVoiceLang] = useState<'ur-PK' | 'en-US'>('ur-PK');
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setHasMounted(true);
    setSessionId(`sess-${Math.random().toString(36).slice(2, 9)}`);
  }, []);

  const SpeechRec = useMemo(() => {
    if (!hasMounted || typeof window === 'undefined') return null;
    const w = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    return w.SpeechRecognition || w.webkitSpeechRecognition || null;
  }, [hasMounted]);

  const canSpeak = hasMounted && typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, open]);

  useEffect(() => {
    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape' && open) setOpen(false);
    }
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [open]);

  async function sendMessage(textToSend?: string) {
    const clean = (textToSend ?? input).trim();
    if (!clean || sending) return;
    setInput('');
    setVoiceError('');
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: clean }]);
    setSending(true);

    const assistantId = `a-${Date.now()}`;
    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({ sessionId, customerId, message: clean }),
      });

      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('text/event-stream') && res.body) {
        setMessages((prev) => [
          ...prev,
          { id: assistantId, role: 'assistant', text: '', products: [] },
        ]);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';

          for (const frame of frames) {
            const line = frame
              .split('\n')
              .find((l) => l.startsWith('data: '));
            if (!line) continue;
            try {
              const ev = JSON.parse(line.slice(6)) as {
                type?: string;
                text?: string;
                reply?: string;
                products?: Product[];
                error?: string;
              };
              if (ev.type === 'chunk' && ev.text) {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId ? { ...m, text: m.text + ev.text } : m
                  )
                );
              } else if (ev.type === 'done') {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId
                      ? {
                          ...m,
                          text: ev.reply || m.text || 'Please contact AL-Kareem on WhatsApp.',
                          products: Array.isArray(ev.products) ? ev.products : [],
                        }
                      : m
                  )
                );
              } else if (ev.type === 'error') {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId
                      ? {
                          ...m,
                          text:
                            ev.error ||
                            'Chat assistant is offline. Use our calculator, FAQ, or WhatsApp.',
                        }
                      : m
                  )
                );
              }
            } catch {
              // Ignore partial SSE JSON frames
            }
          }
        }
        return;
      }

      const json = await res.json();
      if (!res.ok || !json.success) {
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'assistant',
            text: `${json.message || json.error || 'Chat assistant is currently offline.'} You can browse the live calculator, check FAQ, or message us directly on WhatsApp.`,
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: assistantId,
            role: 'assistant',
            text: json.data.reply,
            products: json.data.products || [],
          },
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text: 'Network error. Please use our WhatsApp support button or Live Calculator.',
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  function startVoiceInput() {
    if (!SpeechRec) return;
    setVoiceError('');
    const recognition = new SpeechRec();
    recognition.lang = voiceLang;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    setListening(true);

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    recognition.onerror = (event) => {
      setVoiceError(
        event.error === 'not-allowed'
          ? 'Microphone permission denied. Please type your message or allow microphone access.'
          : 'Could not capture voice clearly. Please try again.'
      );
      setListening(false);
    };
    recognition.onend = () => setListening(false);
    recognition.start();
  }

  function toggleSpeak(msg: ChatMessage) {
    if (!canSpeak) return;
    if (speakingId === msg.id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(msg.text);
    utter.lang = /[\u0600-\u06FF]/.test(msg.text) ? 'ur-PK' : 'en-US';
    utter.onend = () => setSpeakingId(null);
    utter.onerror = () => setSpeakingId(null);
    setSpeakingId(msg.id);
    window.speechSynthesis.speak(utter);
  }

  async function deleteHistory() {
    await fetch(`/api/ai/chat/history?sessionId=${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
    setMessages([{ id: 'welcome-reset', role: 'assistant', text: settings.ai.chatbotGreeting }]);
  }

  return (
    <>
      {!open && (
        <div className="no-print fab-stack">
          {settings.phones[0] && (
            <a
              href={`tel:${settings.phones[0]}`}
              aria-label="Call AL-Kareem Showroom"
              className="fab-btn"
            >
              <Phone size={18} />
            </a>
          )}
          {settings.whatsapp && (
            <a
              href={buildWhatsAppLink(settings.whatsapp, 'Assalam-o-Alaikum AL-Kareem, I want to inquire about a product.')}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="WhatsApp AL-Kareem"
              className="fab-btn fab-btn--whatsapp"
            >
              <MessageSquare size={18} />
            </a>
          )}
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Open AL-Kareem Shop Assistant"
            className="fab-btn--chat"
          >
            <MessageCircle size={20} className="icon-accent" />
            <span className="fab-chat-label">Ask AL-Kareem</span>
          </button>
        </div>
      )}

      {open && (
        <div
          className="no-print chat-panel"
          role="dialog"
          aria-modal="true"
          aria-label="AL-Kareem Assistant Chat"
        >
          <div className="chat-header">
            <div>
              <p className="text-sm fw-700">AL-Kareem Shop Assistant</p>
              <p className="text-xs opacity-85">AI-generated (advisory) · English / Urdu</p>
            </div>
            <div className="row-wrap gap-xs">
              <button
                type="button"
                onClick={() => void deleteHistory()}
                title="Delete my chat history"
                aria-label="Delete my chat history"
                className="icon-btn icon-btn--ghost"
              >
                <Trash2 size={18} />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close assistant"
                className="icon-btn icon-btn--ghost"
              >
                <X size={20} />
              </button>
            </div>
          </div>

          <div className="chat-chips">
            {[
              'Honda CD 70 ki kist?',
              'Mera next kist kab hai?',
              'Documents required?',
            ].map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => void sendMessage(chip)}
                className="tab-chip chat-chip-sm"
              >
                {chip}
              </button>
            ))}
          </div>

          <div className="chat-messages">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`stack-xs ${m.role === 'user' ? 'chat-bubble-stack--user' : 'chat-bubble-stack--assistant'}`}
              >
                <div className={`chat-bubble ${m.role === 'user' ? 'chat-bubble--user' : 'chat-bubble--assistant'}`}>
                  <p className="text-pre">{m.text}</p>
                  {m.role === 'assistant' && canSpeak && (
                    <button
                      type="button"
                      onClick={() => toggleSpeak(m)}
                      aria-label={speakingId === m.id ? 'Stop read aloud' : 'Read reply aloud'}
                      className="btn btn-outline btn-sm chat-listen-btn"
                    >
                      {speakingId === m.id ? <VolumeX size={14} /> : <Volume2 size={14} />}
                      <span>{speakingId === m.id ? 'Stop' : 'Listen'}</span>
                    </button>
                  )}
                </div>

                {m.products && m.products.length > 0 && (
                  <div className="stack-xs w-full">
                    {m.products.map((prod) => (
                      <button
                        key={prod.id}
                        type="button"
                        onClick={() => {
                          onSelectProduct(prod);
                          setOpen(false);
                        }}
                        className="btn btn-outline btn-full chat-prod-btn"
                      >
                        <span className="fw-700">{prod.name}</span>
                        <span className="font-mono-num badge-text-primary">{formatRs(prod.cashPrice)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {sending && <p className="text-xs text-muted">Searching shop catalog...</p>}
            <div ref={endRef} />
          </div>

          {voiceError && (
            <p className="text-xs badge-text-danger chat-voice-err">
              {voiceError}
            </p>
          )}

          <div className="row-between text-xs text-muted chat-subbar">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenFaq();
              }}
              className="footer-link-btn chat-faq-btn"
            >
              View FAQ &amp; Terms
            </button>
            {settings.whatsapp && (
              <a
                href={buildWhatsAppLink(settings.whatsapp, 'Assalam-o-Alaikum AL-Kareem, I need help with an installment plan.')}
                target="_blank"
                rel="noopener noreferrer"
                className="badge-text-primary no-underline"
              >
                Chat on WhatsApp
              </a>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="chat-form"
          >
            {SpeechRec && (
              <>
                <select
                  id="chat-voice-lang"
                  name="voiceLang"
                  aria-label="Voice input language"
                  value={voiceLang}
                  onChange={(e) => setVoiceLang(e.target.value as 'ur-PK' | 'en-US')}
                  className="select chat-lang-select"
                >
                  <option value="ur-PK">UR</option>
                  <option value="en-US">EN</option>
                </select>
                <button
                  type="button"
                  onClick={startVoiceInput}
                  aria-label={listening ? 'Listening for voice' : 'Speak your question'}
                  className={`icon-btn ${listening ? 'btn-outline-danger' : ''}`}
                >
                  {listening ? <MicOff size={18} /> : <Mic size={18} />}
                </button>
              </>
            )}
            <input
              id="chat-message-input"
              name="message"
              aria-label="Type your message to AL-Kareem Shop Assistant"
              autoComplete="off"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={listening ? 'Listening...' : 'Type in English or Roman Urdu...'}
              className="input flex-1"
            />
            <button
              type="submit"
              disabled={sending}
              aria-label="Send chat message"
              className="btn btn-primary chat-send-btn"
            >
              <Send size={18} />
            </button>
          </form>
        </div>
      )}
    </>
  );
};
