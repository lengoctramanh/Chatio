import { useEffect, useRef, useState } from 'react';
import { searchMessagesApi } from '../api/conversations';
import './MessageSearchPanel.css';

export default function MessageSearchPanel({ conversationId, onClose, onAccessRevoked, onSelectMatch }) {
  const [query, setQuery] = useState('');
  const [lastQuery, setLastQuery] = useState('');
  const [results, setResults] = useState([]);
  const [index, setIndex] = useState(-1);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(null);

  useEffect(() => () => pending.current?.abort(), []);

  function select(items, position, keyword) {
    setIndex(position);
    onSelectMatch(items[position] ? { id: items[position].id, keyword } : null);
  }

  async function runSearch(keyword, before = null) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setError('');
    if (!before) {
      setLastQuery(keyword);
      setResults([]);
      setIndex(-1);
      setNextCursor(null);
      onSelectMatch(null);
    }
    try {
      const data = await searchMessagesApi(conversationId, {
        q: keyword, before, signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const seen = new Set(results.map((message) => message.id));
      const items = before
        ? [...results, ...data.messages.filter((message) => !seen.has(message.id))]
        : data.messages;
      setResults(items);
      setNextCursor(data.nextCursor);
      if (!before) select(items, items.length ? 0 : -1, keyword);
      else if (items.length > results.length) select(items, results.length, keyword);
    } catch (err) {
      if (controller.signal.aborted) return;
      if (err.code === 'PASSWORD_CHANGE_REQUIRED' || err.code === 'EMAIL_VERIFICATION_REQUIRED') {
        window.location.reload();
        return;
      }
      if (err.status === 403 || err.status === 404) {
        setResults([]);
        setNextCursor(null);
        onSelectMatch(null);
        onAccessRevoked?.(conversationId, 'Bạn không còn quyền truy cập hội thoại này.');
        return;
      }
      setError(err.message || 'Không thể tìm kiếm tin nhắn.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  function older() {
    if (index + 1 < results.length) select(results, index + 1, lastQuery);
    else if (nextCursor) void runSearch(lastQuery, nextCursor);
  }

  function newer() {
    if (index > 0) select(results, index - 1, lastQuery);
  }

  function submit(event) {
    event.preventDefault();
    const keyword = query.trim();
    if (keyword) void runSearch(keyword);
  }

  return (
    <section className="message-search-panel" aria-label="Tìm kiếm tin nhắn">
      <form className="message-search-form" onSubmit={submit}>
        <input type="search" aria-label="Từ khóa cần tìm" placeholder="Tìm nội dung tin nhắn..."
          value={query} maxLength={100}
          onChange={(event) => setQuery(event.target.value)} />
        <button type="submit" className="primary-btn small" disabled={!query.trim() || loading}>Tìm</button>
        <span className="message-search-count" role="status">
          {loading ? 'Đang tìm...' : lastQuery ? `${index < 0 ? 0 : index + 1}/${results.length}${nextCursor ? '+' : ''}` : ''}
        </span>
        <button type="button" className="secondary-btn small" aria-label="Tin cũ hơn"
          title="Tin cũ hơn" disabled={loading || (!nextCursor && index + 1 >= results.length)}
          onClick={older}>↑</button>
        <button type="button" className="secondary-btn small" aria-label="Tin mới hơn"
          title="Tin mới hơn" disabled={loading || index <= 0} onClick={newer}>↓</button>
        <button type="button" className="secondary-btn small" aria-label="Đóng tìm kiếm"
          onClick={onClose}>×</button>
      </form>
      {error && <div className="banner error" role="alert">{error}</div>}
      {!loading && !error && lastQuery && !results.length && <p>Không tìm thấy tin nhắn phù hợp.</p>}
    </section>
  );
}
