export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const PICKER_MIME_TYPES = 'application/vnd.google-apps.document,text/plain,application/pdf';
export const MAX_DRIVE_TEXT_LENGTH = 500000;

export class DriveApiError extends Error {
  constructor(message, { code = 'unknown', requiresReauth = false } = {}) {
    super(message);
    this.name = 'DriveApiError';
    this.code = code;
    this.requiresReauth = requiresReauth;
  }
}

export function mapDriveStatusError(status) {
  if (status === 401) {
    return new DriveApiError(
      'Your Google Drive sign-in expired. Sign in again to open Drive files.',
      { code: 'token_expired', requiresReauth: true }
    );
  }
  if (status === 403) {
    return new DriveApiError(
      'Access to this Google Drive file was denied. Check your permission or pick the file again.',
      { code: 'access_denied' }
    );
  }
  if (status === 404) {
    return new DriveApiError(
      'This Google Drive file was removed or could not be found.',
      { code: 'not_found' }
    );
  }
  return new DriveApiError(
    'Google Drive could not open this file right now. Please try again.',
    { code: 'upstream_error' }
  );
}

export async function fetchDriveFileContent(fileId, accessToken, fetchImpl = fetch, online = typeof navigator !== 'undefined' ? navigator.onLine : true) {
  if (!online) {
    throw new DriveApiError(
      'You are offline. Connect to the internet to open Google Drive files.',
      { code: 'offline' }
    );
  }
  if (!accessToken) {
    throw new DriveApiError(
      'Sign in again to grant temporary Google Drive access for this session.',
      { code: 'token_missing', requiresReauth: true }
    );
  }
  if (!/^[\w-]{1,200}$/.test(String(fileId || ''))) {
    throw new DriveApiError('Invalid Google Drive file ID.', { code: 'invalid_id' });
  }

  const headers = { Authorization: `Bearer ${accessToken}` };
  let metadataResponse;
  try {
    metadataResponse = await fetchImpl(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,webViewLink&supportsAllDrives=true`,
      { headers }
    );
  } catch {
    throw new DriveApiError(
      'Could not reach Google Drive. Check your internet connection and try again.',
      { code: 'network_error' }
    );
  }

  if (!metadataResponse.ok) {
    throw mapDriveStatusError(metadataResponse.status);
  }

  const metadata = await metadataResponse.json();
  const safeName = metadata.name || 'Untitled Drive document';

  if (metadata.mimeType === 'application/pdf') {
    const fallbackUrl = `https://drive.google.com/file/d/${encodeURIComponent(metadata.id)}/view`;
    const webViewLink = typeof metadata.webViewLink === 'string' && metadata.webViewLink.startsWith('https://')
      ? metadata.webViewLink
      : fallbackUrl;
    return {
      id: metadata.id,
      name: safeName,
      mimeType: metadata.mimeType,
      previewOnly: true,
      webViewLink
    };
  }

  let contentUrl;
  if (metadata.mimeType === 'application/vnd.google-apps.document') {
    contentUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(metadata.id)}/export?mimeType=text%2Fplain`;
  } else if (metadata.mimeType === 'text/plain') {
    contentUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(metadata.id)}?alt=media`;
  } else {
    throw new DriveApiError(
      'Only Google Docs, plain text files, and PDFs are supported.',
      { code: 'unsupported_type' }
    );
  }

  let contentResponse;
  try {
    contentResponse = await fetchImpl(contentUrl, { headers });
  } catch {
    throw new DriveApiError(
      'Could not download the Google Drive document. Check your connection and try again.',
      { code: 'network_error' }
    );
  }

  if (!contentResponse.ok) {
    throw mapDriveStatusError(contentResponse.status);
  }

  const text = await contentResponse.text();
  if (text.length > MAX_DRIVE_TEXT_LENGTH) {
    throw new DriveApiError(
      'This Drive document exceeds the 500,000 character preview limit.',
      { code: 'too_large' }
    );
  }

  return {
    id: metadata.id,
    name: safeName,
    mimeType: metadata.mimeType,
    previewOnly: false,
    text
  };
}
