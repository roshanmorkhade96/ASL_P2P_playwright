// Text out of an uploaded requirement. Only the types below are accepted, and the bytes must match the extension
// (a renamed .exe is refused). Nothing in the document is run: PDF text via unpdf (pdf.js, no scripts), DOCX via
// mammoth's raw-text reader.
import { HttpError } from '../http.ts';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_CHARS = 1_000_000;

export const DOC_TYPES = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain',
  md: 'text/markdown',
} as const;
export type DocExt = keyof typeof DOC_TYPES;

/** A file name safe to show and store: no folders, no control characters, an accepted extension. */
export function checkFileName(name: unknown): { name: string; ext: DocExt } {
  if (typeof name !== 'string') throw new HttpError(400, 'a file name is required');
  const base = name.replace(/\\/g, '/').split('/').pop()!.trim();
  // eslint-disable-next-line no-control-regex
  if (!base || base.length > 150 || /[\u0000-\u001f<>:"|?*]/.test(base)) throw new HttpError(400, 'invalid file name');
  const ext = base.toLowerCase().match(/\.([a-z]+)$/)?.[1];
  if (!ext || !(ext in DOC_TYPES))
    throw new HttpError(415, `only ${Object.keys(DOC_TYPES).map((e) => `.${e}`).join(', ')} files are accepted`);
  return { name: base, ext: ext as DocExt };
}

const tidy = (s: string) =>
  s
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

function cap(text: string): { text: string; note: string | null } {
  if (text.length <= MAX_TEXT_CHARS) return { text, note: null };
  return { text: text.slice(0, MAX_TEXT_CHARS), note: `Text cut at ${MAX_TEXT_CHARS.toLocaleString('en')} characters.` };
}

export function textFromPlain(bytes: Uint8Array): string {
  let s: string;
  try {
    s = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new HttpError(415, 'the text file is not UTF-8 text');
  }
  if (s.includes('\u0000')) throw new HttpError(415, 'the text file contains binary data');
  return s.replace(/^﻿/, '');
}

/** Extract text; `note` explains a partial or empty result (it is shown with the text, never hidden). */
export async function extractText(bytes: Uint8Array, ext: DocExt): Promise<{ text: string; note: string | null }> {
  if (bytes.length === 0) throw new HttpError(400, 'the file is empty');
  if (bytes.length > MAX_UPLOAD_BYTES) throw new HttpError(413, 'the file is larger than 10 MB');
  const head = Buffer.from(bytes.subarray(0, 5)).toString('latin1');
  if (ext === 'pdf') {
    if (head !== '%PDF-') throw new HttpError(415, 'the file is not a PDF');
    let text: string;
    try {
      const { extractText: pdfText, getDocumentProxy } = await import('unpdf');
      const doc = await getDocumentProxy(new Uint8Array(bytes));
      text = (await pdfText(doc, { mergePages: true })).text;
    } catch (err) {
      throw new HttpError(422, `the PDF could not be read: ${(err as Error).message.split('\n')[0].slice(0, 200)}`);
    }
    const out = cap(tidy(text));
    if (!out.text) return { text: '', note: 'No text found in the PDF. It may be a scanned image; upload a text version.' };
    return out;
  }
  if (ext === 'docx') {
    if (!head.startsWith('PK\u0003\u0004')) throw new HttpError(415, 'the file is not a Word (.docx) document');
    let text: string;
    try {
      const mammoth = await import('mammoth');
      text = (await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value;
    } catch (err) {
      throw new HttpError(422, `the Word document could not be read: ${(err as Error).message.split('\n')[0].slice(0, 200)}`);
    }
    const out = cap(tidy(text));
    if (!out.text) return { text: '', note: 'No text found in the Word document.' };
    return out;
  }
  return cap(tidy(textFromPlain(bytes)));
}
