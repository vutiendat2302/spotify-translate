import { SAMPLE_LYRICS_PRESETS } from "../../providers/sample-lyrics.ts";

interface LrcImportPanelProps {
  trackTitle: string;
  initialText: string;
  hasExistingLyrics: boolean;
  onSave: (rawLrc: string) => void;
  onClear?: () => void;
  onCancel?: () => void;
}

export function LrcImportPanel({
  trackTitle,
  initialText,
  hasExistingLyrics,
  onSave,
  onClear,
  onCancel,
}: LrcImportPanelProps) {
  const { useEffect, useState } = Spicetify.React;
  const [text, setText] = useState(initialText);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setText(initialText);
    setError(null);
  }, [initialText]);

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === "string" ? reader.result : "";
      setText(content);
      setError(null);
    };
    reader.onerror = () => {
      setError("Không thể đọc tệp đã chọn.");
    };
    reader.readAsText(file, "utf-8");
  };

  const handleSubmit = () => {
    if (!text.trim()) {
      setError("Vui lòng dán nội dung LRC hoặc chọn một tệp .lrc/.txt.");
      return;
    }
    try {
      setError(null);
      onSave(text);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể lưu LRC.");
    }
  };

  return (
    <section className="st-import-panel">
      <div className="st-import-header">
        <div>
          <h2 className="st-import-title">Nạp lời LRC cho “{trackTitle}”</h2>
          <p className="st-import-desc">
            Hỗ trợ tệp <code>.lrc</code> tiêu chuẩn (1 tầng), LRC đa tầng (cùng timestamp cho lời
            gốc + 2 lời phụ), hoặc lời tĩnh không timestamp. Dữ liệu lưu cục bộ theo bài hát.
          </p>
        </div>
        <label className="st-button-secondary st-file-label">
          Chọn tệp .lrc
          <input
            type="file"
            accept=".lrc,.txt,text/plain"
            className="st-file-input"
            onChange={handleFileChange}
          />
        </label>
      </div>

      <div className="st-presets-row">
        <span className="st-presets-label">Nạp nhanh mẫu test 3 tầng:</span>
        {SAMPLE_LYRICS_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="st-chip-btn"
            title={preset.description}
            onClick={() => {
              setText(preset.rawLrc);
              setError(null);
            }}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <textarea
        className="st-textarea"
        rows={10}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={`[00:02.00]Dòng lời gốc\n[00:02.00]Lớp phụ 1 (tùy chọn)\n[00:02.00]Lớp phụ 2 (tùy chọn)`}
      />

      {error && <p className="st-error-text">{error}</p>}

      <div className="st-import-actions">
        <button type="button" className="st-button" onClick={handleSubmit}>
          Lưu &amp; Hiển thị lời
        </button>
        {hasExistingLyrics && onClear && (
          <button
            type="button"
            className="st-button-danger"
            onClick={onClear}
          >
            Xóa lời đã lưu
          </button>
        )}
        {onCancel && (
          <button
            type="button"
            className="st-button-secondary"
            onClick={onCancel}
          >
            Đóng
          </button>
        )}
      </div>
    </section>
  );
}
