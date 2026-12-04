'use client';

import { Suspense, useState, useEffect, useRef, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import { api, getBaseUrl } from '@/lib/api';
import { chatHistoryPayload, sessionTitleFromQuestion } from '@/lib/chat-session.mjs';

interface Message {
  id: string;
  text: string;
  isUser: boolean;
  sources?: string[];
  citations?: Citation[];
}

interface Citation {
  label: string;
  url: string;
}

interface StreamEvent {
  stage?: 'retrieving' | 'preparing' | 'generating' | 'verifying' | 'complete' | 'error';
  message?: string;
  elapsed_ms?: number;
  token?: string;
  answer?: string;
  sources?: string[];
  citations?: Citation[];
  error?: string;
}

function escapeLeadingOrderedListMarkers(text: string): string {
  return text.replace(/^([ \t]*\d+)\.(?=[ \t]|$)/gm, '$1\\.');
}

function SourceReferences({
  sources,
  citations,
}: {
  sources?: string[];
  citations?: Citation[];
}) {
  const links = new Map((citations ?? []).map(citation => [citation.label, citation.url]));
  return (
    <p className="text-xs text-text-muted mt-2 border-t border-border-primary pt-2">
      Sources:{' '}
      {sources?.length
        ? sources.map((source, index) => {
            const url = links.get(source);
            return (
              <span key={`${source}-${index}`}>
                {index > 0 ? '; ' : ''}
                {url ? (
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline decoration-dotted hover:text-text-primary"
                  >
                    {source}
                  </a>
                ) : source}
              </span>
            );
          })
        : 'No sources available'}
    </p>
  );
}

function ChatContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sessionId = searchParams.get('id');
  const skipSessionReloadRef = useRef(false);
  const sessionPersistedRef = useRef(false);

  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [streamingText, setStreamingText] = useState('');
  const [streamingSources, setStreamingSources] = useState<string[]>([]);
  const [streamingCitations, setStreamingCitations] = useState<Citation[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [progress, setProgress] = useState<Pick<StreamEvent, 'stage' | 'message'> | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  useEffect(() => { scrollToBottom(); }, [messages, streamingText, scrollToBottom]);

  useEffect(() => {
    if (!loading) return;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [loading]);

  useEffect(() => {
    const load = async () => {
      if (skipSessionReloadRef.current) {
        skipSessionReloadRef.current = false;
        setInitialLoading(false);
        return;
      }
      setInitialLoading(true);
      sessionPersistedRef.current = false;
      if (!sessionId) {
        const newId = crypto.randomUUID();
        setCurrentSessionId(newId);
        setMessages([]);
        setInitialLoading(false);
        return;
      }
      const session = await api.getSession(sessionId);
      if (session) {
        setCurrentSessionId(session.id);
        sessionPersistedRef.current = true;
        setMessages(Array.isArray(session.messages) ? session.messages : []);
      } else {
        setCurrentSessionId(sessionId);
        setMessages([]);
      }
      setInitialLoading(false);
    };
    load();
  }, [sessionId]);

  const saveSession = useCallback(async (msgs: Message[], sid: string, firstUserText?: string) => {
    if (msgs.length === 0) return;
    // Only name a brand new session; later saves keep the stored name (and any rename).
    const name = sessionPersistedRef.current
      ? null
      : sessionTitleFromQuestion(firstUserText ?? '');
    try {
      await api.saveSession(sid, name, msgs);
      sessionPersistedRef.current = true;
      window.dispatchEvent(new Event('sessions-updated'));
      if (!sessionId) {
        skipSessionReloadRef.current = true;
        router.replace(`/chat?id=${encodeURIComponent(sid)}`);
      }
    } catch { /* silent */ }
  }, [router, sessionId]);

  const sendMessage = useCallback(async () => {
    const text = input.trim();
    if (!text || loading) return;
    setLoading(true);
    setStreamingText('');
    setStreamingSources([]);
    setStreamingCitations([]);
    setProgress({ stage: 'retrieving', message: 'Searching your knowledge base…' });
    setElapsedSeconds(0);
    const sid = currentSessionId || crypto.randomUUID();
    if (!currentSessionId) setCurrentSessionId(sid);

    const userMsg: Message = { id: crypto.randomUUID(), text, isUser: true };
    const newMsgs = [...messages, userMsg];
    setMessages(newMsgs);
    setInput('');

    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 360000);
    let partialAnswer = '';
    let partialSources: string[] = [];
    let partialCitations: Citation[] = [];
    let finalAnswer: string | null = null;
    let finalSources: string[] | null = null;
    let finalCitations: Citation[] | null = null;

    try {
      const baseUrl = await getBaseUrl();
      const res = await fetch(`${baseUrl}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'text/event-stream',
        },
        body: JSON.stringify({
          text,
          stream: true,
          history: chatHistoryPayload(messages),
        }),
        signal: controller.signal,
      });

      if (!res.ok) throw new Error(`Chat error: ${await res.text()}`);

      if (res.headers.get('content-type')?.includes('text/event-stream')) {
        const reader = res.body?.getReader();
        if (!reader) throw new Error('No response body');
        const decoder = new TextDecoder();
        let buffer = '';
        let finished = false;

        const handleFrame = (frame: string) => {
          for (const line of frame.split(/\r?\n/)) {
            if (!line.startsWith('data: ')) continue;
            const rawData = line.slice(6);
            if (rawData === '[DONE]') {
              finished = true;
              continue;
            }
            const data = JSON.parse(rawData) as StreamEvent;
            if (data.stage) {
              setProgress({ stage: data.stage, message: data.message });
            }
            if (data.error) throw new Error(data.error);
            if (data.token && finalAnswer === null) {
              partialAnswer += data.token;
              setStreamingText(partialAnswer);
            }
            if (Array.isArray(data.sources)) {
              partialSources = data.sources;
              setStreamingSources(data.sources);
            }
            if (Array.isArray(data.citations)) {
              partialCitations = data.citations;
              setStreamingCitations(data.citations);
            }
            if (typeof data.answer === 'string' && data.answer.trim()) {
              finalAnswer = data.answer;
              finalSources = Array.isArray(data.sources) ? data.sources : null;
              finalCitations = Array.isArray(data.citations) ? data.citations : null;
              partialAnswer = data.answer;
              setStreamingText(partialAnswer);
            }
          }
        };

        while (!finished) {
          const { done, value } = await reader.read();
          if (done) {
            buffer += decoder.decode();
            if (buffer.trim()) handleFrame(buffer);
            if (!finished) {
              throw new Error('The chat stream ended before completion.');
            }
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          let boundaryMatch = /\r?\n\r?\n/.exec(buffer);
          while (boundaryMatch) {
            const boundary = boundaryMatch.index;
            const frame = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + boundaryMatch[0].length);
            handleFrame(frame);
            boundaryMatch = /\r?\n\r?\n/.exec(buffer);
          }
        }

        const answerText = finalAnswer ?? partialAnswer;
        if (!answerText.trim()) {
          throw new Error('The chat response did not include a verified answer.');
        }
        const botMsg: Message = {
          id: crypto.randomUUID(),
          text: answerText,
          isUser: false,
          sources: finalSources ?? partialSources,
          citations: finalCitations ?? partialCitations,
        };
        const finalMsgs = [...newMsgs, botMsg];
        setMessages(finalMsgs);
        setStreamingText('');
        saveSession(finalMsgs, sid, text);
      } else {
        const data = await res.json();
        if (typeof data.answer !== 'string' || !data.answer.trim()) {
          throw new Error('The chat response did not include a verified answer.');
        }
        const botMsg: Message = {
          id: crypto.randomUUID(),
          text: data.answer,
          isUser: false,
          sources: data.sources,
          citations: data.citations,
        };
        const finalMsgs = [...newMsgs, botMsg];
        setMessages(finalMsgs);
        saveSession(finalMsgs, sid, text);
      }
    } catch (error: unknown) {
      const errorMessage = error instanceof Error
        ? error.message
        : 'The chat response could not be completed.';
      if (error instanceof Error && error.name === 'AbortError') {
        setProgress({ stage: 'error', message: 'Generation stopped.' });
        const stoppedMsg: Message = {
          id: crypto.randomUUID(),
          text: partialAnswer || 'Response generation stopped before any answer was received.',
          isUser: false,
          sources: partialSources,
          citations: partialCitations,
        };
        const finalMsgs = [...newMsgs, stoppedMsg];
        setMessages(finalMsgs);
        saveSession(finalMsgs, sid, text);
        return;
      }
      setProgress({
        stage: 'error',
        message: errorMessage || 'The chat response could not be completed.',
      });
      const errMsg: Message = { id: crypto.randomUUID(), text: `Error: ${errorMessage}`, isUser: false };
      const finalMsgs = [...newMsgs, errMsg];
      setMessages(finalMsgs);
      saveSession(finalMsgs, sid, text);
    } finally {
      window.clearTimeout(timeoutId);
      setLoading(false);
      setStreamingText('');
      setStreamingSources([]);
      setStreamingCitations([]);
      abortRef.current = null;
      inputRef.current?.focus();
    }
  }, [input, loading, currentSessionId, messages, saveSession]);

  const stopGeneration = () => {
    abortRef.current?.abort();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  if (initialLoading) {
    return (
      <div className="flex-1 flex items-center justify-center text-text-muted text-sm">
        Loading session...
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="flex-1 overflow-y-auto p-4 space-y-4 max-w-3xl mx-auto w-full min-h-0">
        {messages.length === 0 && !streamingText && (
          <div className="flex items-center justify-center h-full">
            <div className="text-center space-y-2">
              <h2 className="text-2xl font-semibold text-text-primary">ORBIT</h2>
              <p className="text-text-muted text-sm">Ask anything about your ingested knowledge graph.</p>
            </div>
          </div>
        )}
        {messages.map(msg => (
          <div key={msg.id} className={`flex ${msg.isUser ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-2xl rounded-2xl px-5 py-3 ${
              msg.isUser
                ? 'bg-accent text-white rounded-br-md'
                : 'bg-bg-tertiary text-text-primary rounded-bl-md border border-border-primary'
            }`}>
              {msg.isUser ? (
                <p className="whitespace-pre-wrap text-sm leading-relaxed">{msg.text}</p>
              ) : (
                <div className="prose prose-invert prose-sm max-w-none">
                  <ReactMarkdown rehypePlugins={[rehypeHighlight]}>
                    {escapeLeadingOrderedListMarkers(msg.text)}
                  </ReactMarkdown>
                </div>
              )}
              {!msg.isUser && (
                <SourceReferences sources={msg.sources} citations={msg.citations} />
              )}
            </div>
          </div>
        ))}
        {(streamingText || (loading && streamingSources.length > 0)) && (
          <div className="flex justify-start">
            <div className="max-w-2xl bg-bg-tertiary text-text-primary rounded-2xl rounded-bl-md border border-border-primary px-5 py-3">
              {streamingText && (
                <div className="prose prose-invert prose-sm max-w-none">
                  <ReactMarkdown rehypePlugins={[rehypeHighlight]}>
                    {escapeLeadingOrderedListMarkers(streamingText)}
                  </ReactMarkdown>
                </div>
              )}
              {streamingText.trim() && streamingSources.length > 0 && (
                <SourceReferences sources={streamingSources} citations={streamingCitations} />
              )}
            </div>
          </div>
        )}
        {loading && (
          <div className="flex justify-start">
            <div
              className="bg-bg-tertiary border border-border-primary rounded-2xl rounded-bl-md px-5 py-3"
              role="status"
              aria-live="polite"
            >
              <div className="flex items-center gap-2 text-sm text-text-primary">
                <span className="w-2 h-2 bg-accent rounded-full animate-pulse" />
                <span className="capitalize">{progress?.stage ?? 'starting'}</span>
                <span className="text-xs text-text-muted">{elapsedSeconds}s elapsed</span>
              </div>
              <p className="text-xs text-text-muted mt-1">
                {progress?.message ?? 'Starting your request…'}
              </p>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <div className="p-4 border-t border-border-primary bg-bg-secondary">
        <div className="max-w-3xl mx-auto flex gap-3 items-end">
          <textarea
            ref={inputRef}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask a question... (Enter to send, Shift+Enter for newline)"
            className="flex-1 resize-none bg-bg-tertiary border border-border-primary rounded-xl px-4 py-3 text-sm text-text-primary placeholder-text-muted focus:outline-none focus:ring-1 focus:ring-accent focus:border-accent transition-colors"
            rows={2}
            disabled={loading}
          />
          {loading ? (
            <button
              onClick={stopGeneration}
              className="px-5 py-3 bg-red-500 hover:bg-red-600 text-white rounded-xl font-medium text-sm transition-colors"
            >
              Stop
            </button>
          ) : (
            <button
              onClick={sendMessage}
              disabled={!input.trim()}
              className="px-5 py-3 bg-accent hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl font-medium text-sm transition-colors"
            >
              Send
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense fallback={<div className="flex items-center justify-center h-full text-text-muted text-sm">Loading...</div>}>
      <ChatContent />
    </Suspense>
  );
}
