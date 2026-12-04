'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import {
  documentListViewState,
  documentStatusLabel,
} from '@/lib/document-list.mjs';

interface KnowledgeDocument {
  id: string;
  filename: string;
  content_type: string;
  status: string;
  chunk_count: number;
  created_at: number;
  error?: string | null;
}

const documentStatusStyles: Record<string, string> = {
  ingested: 'bg-accent-green/10 text-accent-green',
  completed: 'bg-accent-green/10 text-accent-green',
  complete: 'bg-accent-green/10 text-accent-green',
  partial: 'bg-amber-500/10 text-amber-400',
  processing: 'bg-blue-500/10 text-blue-400',
  failed: 'bg-red-500/10 text-red-400',
};

export default function IngestPage() {
  const [textInput, setTextInput] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [ingesting, setIngesting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [statusType, setStatusType] = useState<'success' | 'warning' | 'error' | null>(null);
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [loadingDocuments, setLoadingDocuments] = useState(true);
  const [documentsError, setDocumentsError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const showStatus = useCallback((msg: string, type: 'success' | 'warning' | 'error') => {
    setStatus(msg);
    setStatusType(type);
    setTimeout(() => { setStatus(null); setStatusType(null); }, 4000);
  }, []);

  const refreshDocuments = useCallback(async (showError = true) => {
    try {
      const result = await api.getDocuments();
      setDocuments(result.documents);
      setDocumentsError(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      setDocumentsError(message);
      if (showError) {
        showStatus(`Could not load documents: ${message}`, 'error');
      }
    } finally {
      setLoadingDocuments(false);
    }
  }, [showStatus]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refreshDocuments(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refreshDocuments]);

  const hasProcessingDocuments = documents.some((document) => document.status === 'processing');
  const documentListState = documentListViewState(
    loadingDocuments,
    documentsError,
    documents.length,
  );
  useEffect(() => {
    if (!hasProcessingDocuments) return;

    let active = true;
    let timer: number | undefined;
    let controller: AbortController | undefined;
    const pollDocuments = async () => {
      const currentController = new AbortController();
      controller = currentController;
      try {
        const result = await api.getDocuments(currentController.signal);
        if (active && !currentController.signal.aborted) {
          setDocuments(result.documents);
          setDocumentsError(null);
        }
      } catch (error) {
        if (active && !currentController.signal.aborted) {
          setDocumentsError(error instanceof Error ? error.message : 'Unknown error');
          console.warn('Document status poll failed; retrying.', error);
        }
      } finally {
        if (active) timer = window.setTimeout(pollDocuments, 5000);
      }
    };

    timer = window.setTimeout(pollDocuments, 5000);
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
      controller?.abort();
    };
  }, [hasProcessingDocuments]);

  const ingestText = async () => {
    const text = textInput.trim();
    if (!text || ingesting) return;
    setIngesting(true);
    setStatus(null);
    try {
      const res = await api.ingestText(text);
      setTextInput('');
      showStatus(
        res.message || 'Text ingested successfully.',
        res.status === 'partial' ? 'warning' : 'success',
      );
    } catch (error) {
      showStatus(
        `Ingest failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
        'error',
      );
    } finally {
      await refreshDocuments(false);
      setIngesting(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.[0]) setFile(e.target.files[0]);
  };

  const uploadFile = async () => {
    if (!file || ingesting) return;
    setIngesting(true);
    setStatus(null);
    try {
      const res = await api.ingestFile(file);
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      showStatus(
        res.message || `File "${file.name}" uploaded.`,
        res.status === 'partial' ? 'warning' : 'success',
      );
    } catch (error) {
      showStatus(
        `Upload failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
        'error',
      );
    } finally {
      await refreshDocuments(false);
      setIngesting(false);
    }
  };

  const resetAll = async () => {
    if (!window.confirm('This permanently deletes all knowledge graph data and chat sessions. This cannot be undone. Continue?')) return;
    setResetting(true);
    setStatus(null);
    try {
      await api.reset();
      await api.clearSessions();
      await refreshDocuments();
      window.dispatchEvent(new Event('sessions-updated'));
      showStatus('Knowledge graph and chat sessions cleared.', 'success');
    } catch (error) {
      showStatus(
        `Reset failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
        'error',
      );
    } finally {
      setResetting(false);
    }
  };

  const deleteDocument = async (document: KnowledgeDocument) => {
    if (!window.confirm(`Delete "${document.filename}" from the knowledge base?`)) return;
    try {
      await api.deleteDocument(document.id);
      await refreshDocuments();
      showStatus(`Deleted "${document.filename}".`, 'success');
    } catch (error) {
      showStatus(
        `Delete failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
        'error',
      );
    }
  };

  const isProcessing = ingesting || resetting;

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="max-w-3xl mx-auto space-y-8">

        {/* Text Ingestion */}
        <section>
          <h2 className="text-lg font-semibold text-text-primary mb-1">Ingest Text</h2>
          <p className="text-sm text-text-muted mb-4">Paste or type content to add to the knowledge graph.</p>
          <textarea
            value={textInput}
            onChange={e => setTextInput(e.target.value)}
            placeholder="Paste your text here..."
            className="w-full h-32 bg-bg-tertiary border border-border-primary rounded-xl px-4 py-3 text-sm text-text-primary placeholder-text-muted focus:outline-none focus:ring-1 focus:ring-accent resize-none transition-colors"
            disabled={isProcessing}
          />
          <button
            onClick={ingestText}
            disabled={isProcessing || !textInput.trim()}
            className="mt-3 px-5 py-2.5 bg-accent hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg font-medium text-sm transition-colors"
          >
            {ingesting ? (
              <span className="flex items-center gap-2">
                <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                Processing...
              </span>
            ) : 'Ingest Text'}
          </button>
          {ingesting && <p className="text-xs text-text-muted mt-2">Extracting graph nodes... this may take a moment for larger texts.</p>}
        </section>

        {/* File Upload */}
        <section>
          <h2 className="text-lg font-semibold text-text-primary mb-1">Ingest File</h2>
          <p className="text-sm text-text-muted mb-4">Upload .txt, .pdf, .docx, or .md files.</p>
          <div className="flex items-center gap-3">
            <label className="flex-1 flex items-center gap-3 px-4 py-3 bg-bg-tertiary border border-border-primary border-dashed rounded-xl cursor-pointer hover:border-accent/50 transition-colors">
              <input ref={fileInputRef} type="file" accept=".txt,.pdf,.docx,.md" onChange={handleFileChange} className="sr-only" disabled={isProcessing} />
              <span className="text-2xl">📄</span>
              <div>
                <p className="text-sm text-text-primary">{file ? file.name : 'Choose a file'}</p>
                <p className="text-xs text-text-muted">{file ? `${(file.size / 1024).toFixed(1)} KB` : 'or drag and drop'}</p>
              </div>
            </label>
            {file && (
              <button
                onClick={uploadFile}
                disabled={isProcessing}
                className="px-5 py-3 bg-accent-green hover:bg-emerald-600 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl font-medium text-sm transition-colors"
              >
                {ingesting ? (
                  <span className="flex items-center gap-2">
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Processing...
                  </span>
                ) : 'Upload'}
              </button>
            )}
            {ingesting && <p className="text-xs text-text-muted mt-2">Extracting graph nodes... this may take a moment for larger files.</p>}
          </div>
        </section>

        <section>
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-lg font-semibold text-text-primary">Knowledge Documents</h2>
              <p className="text-sm text-text-muted">Uploaded documents and ingestion status.</p>
            </div>
            <button onClick={() => refreshDocuments()} className="text-xs text-accent hover:underline">Refresh</button>
          </div>
          {documentListState === 'loading' ? (
            <p className="text-sm text-text-muted">Loading documents...</p>
          ) : documentListState === 'error' ? (
            <p role="alert" className="text-sm text-red-400 rounded-xl border border-red-500/30 p-4">
              Could not load the document list: {documentsError}. Check the backend/database connection and try Refresh again.
            </p>
          ) : documentListState === 'empty' ? (
            <p className="text-sm text-text-muted rounded-xl border border-border-primary p-4">
              Your knowledge base is empty. Upload a document or add text to get started.
            </p>
          ) : (
            <>
              {documentListState === 'documents-with-error' && (
                <p role="alert" className="mb-3 rounded-xl border border-red-500/30 p-4 text-sm text-red-400">
                  Could not refresh the document list: {documentsError}. Existing entries are shown below when available.
                </p>
              )}
              <div className="space-y-2">
                {documents.map(document => {
                  const normalizedStatus = document.status.toLowerCase();
                  const statusLabel = documentStatusLabel(document.status);
                  const statusStyle = documentStatusStyles[normalizedStatus] ?? 'bg-bg-tertiary text-text-muted';
                  const createdAt = new Date(document.created_at);
                  return (
                    <div key={document.id} className="flex items-center justify-between gap-4 rounded-xl border border-border-primary bg-bg-secondary p-4">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-text-primary">{document.filename}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-text-muted">
                          <span>{document.chunk_count} chunks</span>
                          <span aria-hidden="true">·</span>
                          <span>{document.content_type}</span>
                          <span aria-hidden="true">·</span>
                          <time dateTime={createdAt.toISOString()}>
                            Added {createdAt.toLocaleDateString()}
                          </time>
                          <span className={`rounded-full px-2 py-0.5 font-medium ${statusStyle}`}>
                            {statusLabel}
                          </span>
                        </div>
                        {document.error && (
                          <p className={`mt-1 text-xs ${normalizedStatus === 'partial' ? 'text-amber-400' : 'text-red-400'}`}>
                            {document.error}
                          </p>
                        )}
                      </div>
                      <button
                        onClick={() => deleteDocument(document)}
                        disabled={document.status === 'processing'}
                        className="shrink-0 rounded-lg border border-red-500/30 px-3 py-1.5 text-xs text-red-400 hover:bg-red-500/10 disabled:opacity-40"
                      >
                        Delete
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>

        {/* Status Messages */}
        {status && (
          <div className={`px-4 py-3 rounded-xl text-sm font-medium ${
            statusType === 'success'
              ? 'bg-accent-green/10 text-accent-green border border-accent-green/20'
              : statusType === 'warning'
                ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                : 'bg-red-500/10 text-red-400 border border-red-500/20'
          }`}>
            {status}
          </div>
        )}

        {/* Danger Zone */}
        <section className="border border-red-500/30 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <span className="text-red-400 text-lg">⚠️</span>
            <h3 className="text-lg font-semibold text-red-400">Danger Zone</h3>
          </div>
          <p className="text-sm text-text-muted">Irreversibly wipe the entire knowledge graph and all saved chat sessions.</p>
          <button
            onClick={resetAll}
            disabled={resetting}
            className="px-5 py-2.5 bg-danger hover:bg-danger-hover disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg font-medium text-sm transition-colors"
          >
            {resetting ? (
              <span className="flex items-center gap-2">
                <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                Wiping...
              </span>
            ) : 'Delete All Knowledge Graph Data'}
          </button>
        </section>
      </div>
    </div>
  );
}
