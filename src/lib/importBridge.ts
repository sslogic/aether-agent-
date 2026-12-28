import { SERVER_ORIGIN } from './api';

export interface ImportedAttachment {
  id: string;
  kind: 'file' | 'image';
  name: string;
  mime?: string;
  textContent?: string;
  imageUrl?: string;
  source: 'device' | 'gallery';
}

export function resolveGalleryUrl(url: string): string {
  if (!url) return '';
  if (/^https?:\/\//i.test(url) || url.startsWith('data:')) return url;
  return `${SERVER_ORIGIN}${url.startsWith('/') ? '' : '/'}${url}`;
}

export function readFileAsAttachment(file: File): Promise<ImportedAttachment> {
  return new Promise((resolve, reject) => {
    const isImage = file.type.startsWith('image/');
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.onload = () => {
      const result = String(reader.result || '');
      if (isImage) {
        resolve({
          id: crypto.randomUUID(),
          kind: 'image',
          name: file.name,
          mime: file.type,
          imageUrl: result,
          source: 'device',
        });
      } else {
        resolve({
          id: crypto.randomUUID(),
          kind: 'file',
          name: file.name,
          mime: file.type || 'text/plain',
          textContent: result,
          source: 'device',
        });
      }
    };
    if (isImage) reader.readAsDataURL(file);
    else reader.readAsText(file);
  });
}

export function formatAttachmentsForPrompt(attachments: ImportedAttachment[]): string {
  if (!attachments.length) return '';
  const blocks = attachments.map((att) => {
    if (att.kind === 'image') {
      return `[Attached Image: ${att.name}${att.imageUrl && !att.imageUrl.startsWith('data:') ? ` (${att.imageUrl})` : ''}]`;
    }
    const snippet = String(att.textContent || '').slice(0, 16000);
    return `[Imported File: ${att.name}]\n\`\`\`\n${snippet}\n\`\`\``;
  });
  return blocks.join('\n\n');
}
