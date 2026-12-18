import { useRef } from 'react';
import { ATTACHMENT_ACCEPT } from '../api/files';
import './FileAttachment.css';

export default function FileUploadButton({ disabled, onSelect }) {
  const inputRef = useRef(null);

  return (
    <>
      <input ref={inputRef} type="file" hidden accept={ATTACHMENT_ACCEPT} disabled={disabled}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) onSelect(file);
        }} />
      <button type="button" className="secondary-btn small file-picker-btn" title="Đính kèm tệp (tối đa 10 MB)"
        aria-label="Đính kèm tệp" disabled={disabled} onClick={() => inputRef.current?.click()}>
        <span aria-hidden="true">📎</span> <span className="file-picker-label">Đính kèm</span>
      </button>
    </>
  );
}
