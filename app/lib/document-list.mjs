/**
 * @typedef {object} KnowledgeDocument
 * @property {string} id
 * @property {string} filename
 * @property {string} content_type
 * @property {string} status
 * @property {number} chunk_count
 * @property {number} created_at
 * @property {string | null} error
 */

/**
 * @param {unknown} value
 * @returns {KnowledgeDocument[]}
 */
export function parseDocumentsResponse(value) {
  if (
    typeof value !== 'object'
    || value === null
    || !('documents' in value)
    || !Array.isArray(value.documents)
  ) {
    throw new Error('Document list response was invalid.');
  }

  return value.documents.map((document) => {
    if (
      typeof document !== 'object'
      || document === null
      || !('id' in document)
      || typeof document.id !== 'string'
      || !document.id
      || !('filename' in document)
      || typeof document.filename !== 'string'
      || !document.filename
      || !('content_type' in document)
      || typeof document.content_type !== 'string'
      || !('status' in document)
      || typeof document.status !== 'string'
      || !document.status
      || !('chunk_count' in document)
      || typeof document.chunk_count !== 'number'
      || !Number.isInteger(document.chunk_count)
      || document.chunk_count < 0
      || !('created_at' in document)
      || typeof document.created_at !== 'number'
      || !Number.isFinite(document.created_at)
      || !('error' in document)
      || (document.error !== null && typeof document.error !== 'string')
    ) {
      throw new Error('Document list contained an invalid record.');
    }

    return {
      id: document.id,
      filename: document.filename,
      content_type: document.content_type,
      status: document.status,
      chunk_count: document.chunk_count,
      created_at: document.created_at,
      error: document.error,
    };
  });
}

/**
 * @param {string} status
 * @returns {string}
 */
export function documentStatusLabel(status) {
  switch (status.toLowerCase()) {
    case 'ingested':
    case 'completed':
    case 'complete':
      return 'Completed';
    case 'partial':
      return 'Partial';
    case 'processing':
      return 'Processing';
    case 'failed':
      return 'Failed';
    default:
      return `Unknown (${status})`;
  }
}

/**
 * @param {boolean} loading
 * @param {string | null} error
 * @param {number} documentCount
 * @returns {'loading' | 'error' | 'empty' | 'documents' | 'documents-with-error'}
 */
export function documentListViewState(loading, error, documentCount) {
  if (loading) return 'loading';
  if (documentCount > 0) return error ? 'documents-with-error' : 'documents';
  return error ? 'error' : 'empty';
}
