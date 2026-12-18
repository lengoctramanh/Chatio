import { useState } from 'react';
import { downloadFileApi, formatFileSize } from '../api/files';
import './FileAttachment.css';

export default function FileAttachment({ file }) {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');

  async function download() {
    if (downloading) return;
    setDownloading(true);
    setError('');
    try {
      const blob = await downloadFileApi(file.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.originalName;
      document.body.appendChild(link);
      try { link.click(); }
      finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30_000);
      }
    } catch (err) {
      setError(err.message || 'Không tải được tệp.');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="file-attachment">
      <div className="file-attachment-row">
        <span className="file-type-icon" aria-hidden="true">{file.originalName.split('.').at(-1)?.slice(0, 4).toUpperCase() || 'FILE'}</span>
        <div className="file-attachment-info">
          <strong title={file.originalName}>{file.originalName}</strong>
          <span>{formatFileSize(file.sizeBytes)}</span>
        </div>
        <button type="button" className="secondary-btn small file-download-btn" disabled={downloading} onClick={download}>
          {downloading ? 'Đang tải...' : '↓ Tải xuống'}
        </button>
      </div>
      {error && <span className="file-attachment-error" role="alert">{error}</span>}
    </div>
  );
}
