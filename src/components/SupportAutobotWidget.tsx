import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Mail,
  MessageCircle,
  MessageSquareText,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import {
  SUPPORT_CONTACT_MESSAGE,
  SUPPORT_FALLBACK_MESSAGE,
  SUPPORT_FAQS,
  SUPPORT_QUICK_CHIPS,
  SUPPORT_WELCOME_MESSAGE,
  type SupportQuickChip,
  buildSupportMailtoUrl,
  buildSupportWhatsAppUrl,
  findBestSupportFaq,
  isContactIntent,
} from '../data/support-faq';

interface ChatMessage {
  id: string;
  sender: 'bot' | 'user';
  text: string;
  title?: string;
  timestamp: string;
}

function nowTimeLabel(): string {
  try {
    return new Date().toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function createInitialMessages(): ChatMessage[] {
  return [
    {
      id: 'welcome-0',
      sender: 'bot',
      text: SUPPORT_WELCOME_MESSAGE,
      timestamp: nowTimeLabel(),
    },
  ];
}

function renderFormattedText(text: string): React.ReactNode {
  const lines = text.split('\n');
  return lines.map((line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
    return (
      <React.Fragment key={lineIdx}>
        {parts.map((part, partIdx) => {
          if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
            return (
              <strong key={partIdx} className="font-semibold text-slate-900">
                {part.slice(2, -2)}
              </strong>
            );
          }
          if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
            return (
              <code
                key={partIdx}
                className="px-1 py-0.5 text-[11px] font-mono bg-slate-100 text-slate-800 border border-slate-200 rounded"
              >
                {part.slice(1, -1)}
              </code>
            );
          }
          if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
            return (
              <em key={partIdx} className="italic text-slate-600">
                {part.slice(1, -1)}
              </em>
            );
          }
          return <React.Fragment key={partIdx}>{part}</React.Fragment>;
        })}
        {lineIdx < lines.length - 1 && <br />}
      </React.Fragment>
    );
  });
}

export const SupportAutobotWidget: React.FC = () => {
  const { mode, user, activeCompany, userRole } = useErp();
  const [open, setOpen] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>(() => createInitialMessages());
  const [lastUserQuery, setLastUserQuery] = useState('');
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open]);

  const roleLabel =
    mode === 'auth' || mode === 'demo'
      ? userRole === 'owner'
        ? 'Owner'
        : userRole === 'akuntan'
        ? 'Akuntan'
        : 'Kasir'
      : '';

  const supportContext = useMemo(
    () => ({
      email: user?.email ?? null,
      companyName: activeCompany?.name ?? (mode === 'demo' ? 'Mode Demo' : null),
      role: roleLabel || null,
      issue: lastUserQuery || null,
    }),
    [user?.email, activeCompany?.name, mode, roleLabel, lastUserQuery],
  );

  const whatsappUrl = useMemo(() => buildSupportWhatsAppUrl(supportContext), [supportContext]);
  const mailtoUrl = useMemo(() => buildSupportMailtoUrl(supportContext), [supportContext]);

  const appendMessagePair = (userText: string, botReply: { title?: string; text: string }) => {
    const stamp = nowTimeLabel();
    const idBase = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setLastUserQuery(userText);
    setMessages((prev) => [
      ...prev,
      { id: `u-${idBase}`, sender: 'user', text: userText, timestamp: stamp },
      {
        id: `b-${idBase}`,
        sender: 'bot',
        title: botReply.title,
        text: botReply.text,
        timestamp: stamp,
      },
    ]);
  };

  const handleChipClick = (chip: SupportQuickChip) => {
    if (chip.action === 'contact') {
      appendMessagePair(chip.label, {
        title: 'Hubungi Dukungan Resmi',
        text: SUPPORT_CONTACT_MESSAGE,
      });
      return;
    }

    const faq = chip.faqId
      ? SUPPORT_FAQS.find((item) => item.id === chip.faqId)
      : undefined;
    if (faq) {
      appendMessagePair(chip.label, {
        title: faq.question,
        text: faq.answer,
      });
      return;
    }

    if (chip.query) {
      handleSubmitQuery(chip.query);
    }
  };

  const handleSubmitQuery = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    setInputValue('');

    const match = findBestSupportFaq(trimmed);
    if (match) {
      appendMessagePair(trimmed, {
        title: match.item.question,
        text: match.item.answer,
      });
      return;
    }

    if (isContactIntent(trimmed)) {
      appendMessagePair(trimmed, {
        title: 'Hubungi Dukungan Resmi',
        text: SUPPORT_CONTACT_MESSAGE,
      });
      return;
    }

    appendMessagePair(trimmed, {
      text: SUPPORT_FALLBACK_MESSAGE,
    });
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleSubmitQuery(inputValue);
  };

  const handleClearChat = () => {
    setMessages(createInitialMessages());
    setLastUserQuery('');
    setInputValue('');
    inputRef.current?.focus();
  };

  return (
    <div className="no-print print:hidden">
      {open && (
        <section
          role="dialog"
          aria-label="Asisten VentureLedger ERP"
          className="fixed bottom-[68px] right-3 left-3 sm:left-auto sm:right-5 sm:bottom-[76px] z-50 sm:w-[376px] max-h-[min(78vh,620px)] flex flex-col bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden"
        >
          {/* Header */}
          <div className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-sky-600/90 flex items-center justify-center shrink-0">
                <MessageSquareText className="w-4 h-4 text-white" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold leading-tight truncate">
                  Asisten VentureLedger ERP
                </h2>
                <p className="text-[11px] text-slate-300 truncate">
                  Manual Book Edisi 2027 · Lokal
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleClearChat}
                title="Bersihkan Chat"
                aria-label="Bersihkan Chat"
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-200 hover:text-white hover:bg-slate-800 rounded-md transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Bersihkan</span>
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                title="Tutup bantuan"
                aria-label="Tutup bantuan"
                className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Messages & Quick Chips */}
          <div
            ref={scrollRef}
            className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3 bg-slate-50"
          >
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.sender === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[90%] px-3 py-2 rounded-xl text-xs leading-relaxed shadow-sm ${
                    msg.sender === 'user'
                      ? 'bg-sky-700 text-white rounded-br-sm'
                      : 'bg-white text-slate-700 border border-slate-200 rounded-bl-sm'
                  }`}
                >
                  {msg.title && (
                    <p className="font-semibold text-slate-900 mb-1">
                      {msg.title}
                    </p>
                  )}
                  <div>{msg.sender === 'bot' ? renderFormattedText(msg.text) : msg.text}</div>
                </div>
                {msg.timestamp && (
                  <span className="text-[10px] text-slate-400 mt-0.5 px-1">
                    {msg.timestamp}
                  </span>
                )}
              </div>
            ))}

            {/* Quick topic chips */}
            <div className="pt-1">
              <p className="text-[11px] font-medium text-slate-500 mb-1.5 px-0.5">
                Topik cepat:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {SUPPORT_QUICK_CHIPS.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => handleChipClick(chip)}
                    className="px-2.5 py-1 text-[11px] font-medium bg-white text-slate-700 border border-slate-200 rounded-lg hover:bg-sky-50 hover:border-sky-300 hover:text-sky-800 transition-colors text-left"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Search / Question Input */}
          <form
            onSubmit={handleFormSubmit}
            className="px-3 py-2.5 bg-white border-t border-slate-200 flex items-center gap-2 shrink-0"
          >
            <input
              ref={inputRef}
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="Ketik pertanyaan Anda (mis. gopay, stok, 2027)..."
              aria-label="Ketik pertanyaan bantuan"
              className="flex-1 min-w-0 px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
            />
            <button
              type="submit"
              disabled={!inputValue.trim()}
              aria-label="Kirim pertanyaan"
              className="p-2 bg-slate-900 text-white rounded-lg hover:bg-sky-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>

          {/* Mandatory Escalation Footer */}
          <div className="px-3.5 py-2.5 bg-slate-50 border-t border-slate-200 space-y-2 shrink-0">
            <div className="flex items-center gap-2">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Hubungi Admin via WhatsApp</span>
              </a>
              <a
                href={mailtoUrl}
                className="inline-flex items-center gap-1 px-2.5 py-2 text-[11px] font-medium text-sky-700 hover:text-sky-900 hover:bg-sky-50 border border-slate-200 bg-white rounded-lg transition-colors whitespace-nowrap"
              >
                <Mail className="w-3.5 h-3.5 shrink-0" />
                <span>Kirim Email</span>
              </a>
            </div>
            <p className="flex items-center justify-center gap-1 text-[10px] text-slate-500 text-center">
              <ShieldCheck className="w-3 h-3 text-slate-400 shrink-0" />
              <span>Tim kami tidak pernah meminta kata sandi akun Anda.</span>
            </p>
          </div>
        </section>
      )}

      {/* Floating circular toggle button */}
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={open ? 'Tutup Autobot Bantuan' : 'Buka Autobot Bantuan'}
        aria-expanded={open}
        title="Autobot Bantuan"
        className="fixed bottom-3.5 right-3.5 sm:bottom-5 sm:right-5 z-40 w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-slate-900 hover:bg-sky-700 text-white border border-slate-700 shadow-lg hover:shadow-xl flex items-center justify-center transition-all focus:outline-none focus:ring-2 focus:ring-sky-500 focus:ring-offset-2"
      >
        {open ? (
          <X className="w-5 h-5" />
        ) : (
          <MessageCircle className="w-5 h-5" />
        )}
      </button>
    </div>
  );
};
