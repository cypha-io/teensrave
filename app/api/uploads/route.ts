import { NextRequest, NextResponse } from 'next/server';
import { IMAGE_TYPES, MAX_IMAGE_BYTES, mediaUrl, storeFile } from '@/lib/media';
import { sessionFromRequest } from '@/lib/session';

// Staff photo uploads (ID card photos for members, sponsors, vendors, performers and media).
export async function POST(request: NextRequest) {
  const session = await sessionFromRequest(request);
  if (!session || session.mustChangePassword) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose a file to upload.' }, { status: 400 });

  try {
    const key = await storeFile(file, 'photos', IMAGE_TYPES, MAX_IMAGE_BYTES);
    return NextResponse.json({ url: mediaUrl(key) }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Upload failed.';
    console.error('Upload failed:', error);
    return NextResponse.json({ error: message }, { status: message.startsWith('File storage') ? 503 : 400 });
  }
}
