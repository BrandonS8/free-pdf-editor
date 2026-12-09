/** All user-facing UI text lives here (i18n-ready). */
export const strings = {
  appName: 'Free PDF Editor',
  landing: {
    headline: 'Edit PDFs right in your browser',
    openPdf: 'Open PDF',
    dropHint: 'or drag and drop a PDF anywhere on this page',
    privacy: 'Your files never leave your device',
    dropOverlay: 'Drop your PDF to open it',
    notPdf: 'That file is not a PDF. Please choose a .pdf file.',
    opened: (name: string) => `Opened ${name}. The editor is coming soon.`,
  },
} as const;
