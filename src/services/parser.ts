import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import Tesseract from 'tesseract.js';
import type { DocumentFileType, ParsedSegment, SheetPreviewData } from '../types/documind';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

export const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

const EXTENSION_MAP: Record<string, DocumentFileType> = {
  pdf: 'pdf',
  docx: 'docx',
  txt: 'txt',
  md: 'md',
  markdown: 'md',
  csv: 'csv',
  xlsx: 'xlsx',
  xls: 'xlsx',
  png: 'png',
  jpg: 'jpg',
  jpeg: 'jpg',
};

export interface ValidatedFileInfo {
  fileType: DocumentFileType;
  mimeType: string;
}

export function validateUploadFile(file: File): ValidatedFileInfo {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const fileType = EXTENSION_MAP[ext];
  if (!fileType) {
    throw new Error(
      `Unsupported file format ".${ext || 'unknown'}". Supported formats: PDF, DOCX, TXT, Markdown, CSV, XLSX, PNG, JPG.`
    );
  }
  if (file.size === 0) {
    throw new Error(`File "${file.name}" is empty (0 bytes).`);
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error(
      `File "${file.name}" exceeds the 25 MB upload limit (${(file.size / (1024 * 1024)).toFixed(1)} MB).`
    );
  }
  const mimeFallback: Record<DocumentFileType, string> = {
    pdf: 'application/pdf',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    txt: 'text/plain',
    md: 'text/markdown',
    csv: 'text/csv',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    png: 'image/png',
    jpg: 'image/jpeg',
  };
  return {
    fileType,
    mimeType: file.type || mimeFallback[fileType],
  };
}

export async function computeSha256(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface ParsedDocumentOutput {
  segments: ParsedSegment[];
  fullText: string;
  pageCount: number | null;
  ocrApplied: boolean;
  previewDataUrl?: string;
  sheetPreviews?: SheetPreviewData[];
}

function detectHeadingLine(text: string): string | null {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;
  const first = lines[0];
  if (first.startsWith('#')) {
    return first.replace(/^#+\s*/, '').slice(0, 120);
  }
  if (first.length <= 80 && /^[A-Z0-9][A-Za-z0-9\s\-:&,/().]{2,78}$/.test(first) && !first.endsWith('.')) {
    return first;
  }
  return null;
}

async function runOcrOnCanvasOrBlob(source: HTMLCanvasElement | Blob | string): Promise<string> {
  const result = await Tesseract.recognize(source, 'eng');
  return (result.data.text ?? '').trim();
}

async function parsePdf(
  file: File,
  ocrEnabled: boolean,
  onProgress?: (pct: number) => void
): Promise<ParsedDocumentOutput> {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;
  const numPages = pdf.numPages;
  const segments: ParsedSegment[] = [];
  let ocrApplied = false;
  let previewDataUrl: string | undefined;

  for (let pageNum = 1; pageNum <= numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    const items = Array.isArray(textContent?.items) ? textContent.items : [];
    const strings = items
      .map((item) => (item && typeof item === 'object' && 'str' in item ? String(item.str ?? '') : ''))
      .filter((s) => s.length > 0);
    let pageText = strings.join(' ').replace(/\s+/g, ' ').trim();

    // Render page 1 thumbnail for visual preview or scanned OCR fallback (non-fatal if canvas/OCR fails)
    if (pageNum === 1 || (ocrEnabled && pageText.length < 30)) {
      try {
        const viewport = page.getViewport({ scale: pageNum === 1 && pageText.length >= 30 ? 1.0 : 1.6 });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          await page.render({ canvasContext: ctx, viewport, canvas }).promise;
          if (pageNum === 1) {
            previewDataUrl = canvas.toDataURL('image/png');
          }
          if (ocrEnabled && pageText.length < 30) {
            try {
              const ocrText = await runOcrOnCanvasOrBlob(canvas);
              if (ocrText.length > pageText.length) {
                pageText = ocrText;
                ocrApplied = true;
              }
            } catch {
              // Ignore OCR failures on sparse pages
            }
          }
        }
      } catch {
        // Non-fatal thumbnail/canvas render failure
      }
    }

    if (pageText.length > 0) {
      segments.push({
        text: pageText,
        pageNumber: pageNum,
        sectionHeading: detectHeadingLine(pageText),
      });
    }

    onProgress?.(Math.round((pageNum / numPages) * 40) + 10);
  }

  const fullText = segments.map((s) => `[Page ${s.pageNumber}]\n${s.text}`).join('\n\n');
  return {
    segments,
    fullText,
    pageCount: numPages,
    ocrApplied,
    previewDataUrl,
  };
}

async function parseDocx(file: File): Promise<ParsedDocumentOutput> {
  const arrayBuffer = await file.arrayBuffer();
  const [rawResult, htmlResult] = await Promise.all([
    mammoth.extractRawText({ arrayBuffer }),
    mammoth.convertToHtml({ arrayBuffer }),
  ]);

  const rawText = rawResult.value.trim();
  const parser = new DOMParser();
  const htmlDoc = parser.parseFromString(htmlResult.value, 'text/html');
  const blocks = Array.from(htmlDoc.body.children);

  const segments: ParsedSegment[] = [];
  let currentHeading: string | null = null;
  let buffer: string[] = [];

  const flush = () => {
    const text = buffer.join('\n').trim();
    if (text) {
      segments.push({
        text,
        sectionHeading: currentHeading,
      });
    }
    buffer = [];
  };

  for (const el of blocks) {
    const tag = el.tagName.toLowerCase();
    const txt = (el.textContent ?? '').trim();
    if (!txt) continue;
    if (/^h[1-6]$/.test(tag)) {
      flush();
      currentHeading = txt.slice(0, 120);
      buffer.push(txt);
    } else {
      buffer.push(txt);
      if (buffer.join('\n').length > 1400) {
        flush();
      }
    }
  }
  flush();

  if (segments.length === 0 && rawText) {
    segments.push({ text: rawText, sectionHeading: detectHeadingLine(rawText) });
  }

  return {
    segments,
    fullText: rawText,
    pageCount: null,
    ocrApplied: false,
  };
}

async function parseSpreadsheet(file: File): Promise<ParsedDocumentOutput> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const segments: ParsedSegment[] = [];
  const sheetPreviews: SheetPreviewData[] = [];
  const textBlocks: string[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
    if (rows.length === 0) continue;

    const cleanRows = rows.map((r) => r.map((cell) => String(cell ?? '').trim()));
    const headers = cleanRows[0] ?? [];
    const dataRows = cleanRows.slice(1).filter((r) => r.some((cell) => cell !== ''));

    sheetPreviews.push({
      sheetName,
      headers,
      rows: dataRows.slice(0, 50),
    });

    const batchSize = 20;
    for (let i = 0; i < dataRows.length; i += batchSize) {
      const batch = dataRows.slice(i, i + batchSize);
      const startRow = i + 2;
      const endRow = i + batch.length + 1;
      const rowRef = `Rows ${startRow}-${endRow}`;
      const formattedLines = batch.map((row, idx) => {
        const pairs = headers
          .map((h, colIdx) => `${h || `Col ${colIdx + 1}`}: ${row[colIdx] ?? ''}`)
          .join(' | ');
        return `Row ${startRow + idx}: ${pairs}`;
      });
      const blockText = formattedLines.join('\n');
      segments.push({
        text: blockText,
        sheetName,
        rowReference: rowRef,
      });
      textBlocks.push(`Sheet: ${sheetName} (${rowRef})\n${blockText}`);
    }
  }

  return {
    segments,
    fullText: textBlocks.join('\n\n'),
    pageCount: null,
    ocrApplied: false,
    sheetPreviews,
  };
}

async function parsePlainTextOrMarkdown(file: File): Promise<ParsedDocumentOutput> {
  const text = (await file.text()).trim();
  const lines = text.split('\n');
  const segments: ParsedSegment[] = [];
  let currentHeading: string | null = null;
  let buffer: string[] = [];

  const flush = () => {
    const joined = buffer.join('\n').trim();
    if (joined) {
      segments.push({
        text: joined,
        sectionHeading: currentHeading,
      });
    }
    buffer = [];
  };

  for (const line of lines) {
    const mdHeading = line.match(/^#{1,6}\s+(.+)$/);
    if (mdHeading) {
      flush();
      currentHeading = mdHeading[1].trim().slice(0, 120);
      buffer.push(line);
    } else {
      buffer.push(line);
      if (buffer.join('\n').length > 1500) {
        flush();
      }
    }
  }
  flush();

  return {
    segments,
    fullText: text,
    pageCount: null,
    ocrApplied: false,
  };
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function parseImageFile(file: File, ocrEnabled: boolean): Promise<ParsedDocumentOutput> {
  const previewDataUrl = await fileToDataUrl(file);
  let ocrText = '';
  let ocrApplied = false;

  if (ocrEnabled) {
    try {
      ocrText = await runOcrOnCanvasOrBlob(file);
      ocrApplied = ocrText.length > 0;
    } catch {
      ocrText = '';
    }
  }

  const fallbackText =
    ocrText ||
    `Visual document "${file.name}" (${file.type || 'image'}). No machine-readable text was extracted via OCR; use Multimodal Intelligence to inspect charts, diagrams, or scanned contents.`;

  return {
    segments: [
      {
        text: fallbackText,
        sectionHeading: ocrApplied ? 'OCR Extracted Text' : 'Visual Asset Metadata',
      },
    ],
    fullText: ocrText || fallbackText,
    pageCount: 1,
    ocrApplied,
    previewDataUrl,
  };
}

export async function parseDocumentFile(
  file: File,
  fileType: DocumentFileType,
  ocrEnabled: boolean,
  onProgress?: (pct: number) => void
): Promise<ParsedDocumentOutput> {
  switch (fileType) {
    case 'pdf':
      return parsePdf(file, ocrEnabled, onProgress);
    case 'docx':
      return parseDocx(file);
    case 'csv':
    case 'xlsx':
      return parseSpreadsheet(file);
    case 'txt':
    case 'md':
      return parsePlainTextOrMarkdown(file);
    case 'png':
    case 'jpg':
      return parseImageFile(file, ocrEnabled);
  }
}
