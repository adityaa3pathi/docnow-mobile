// Native file and share-sheet code for text files, kept out of tested modules (like pdf.ts).
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

/** Writes a CSV to the app cache, then opens the phone's share sheet (save to Files, email, WhatsApp). */
export async function shareCsv(text: string, fileName: string, dialogTitle: string) {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this phone.');
  const file = new File(Paths.cache, fileName);
  file.create({ overwrite: true });
  // BOM so Excel reads ₹ and names as UTF-8.
  file.write(`﻿${text}`);
  await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text', dialogTitle });
}
