import { NextRequest, NextResponse } from 'next/server';
import { publishLive } from '@/lib/live';
import { db } from '@/lib/db';
import { mediaAccreditation } from '@/lib/schema';
import { eq } from 'drizzle-orm';
import { sendEmail } from '@/lib/email';
import { applicationDecision } from '@/lib/email-templates';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!db) {
      return NextResponse.json(
        { error: 'Database not configured' },
        { status: 500 }
      );
    }

    const { id } = await params;
    const { status, reviewerNotes } = await request.json();

    if (!status || !['pending', 'approved', 'rejected'].includes(status)) {
      return NextResponse.json(
        { error: 'Valid status is required (pending, approved, rejected)' },
        { status: 400 }
      );
    }

    const [previous] = await db.select({ status: mediaAccreditation.status }).from(mediaAccreditation).where(eq(mediaAccreditation.id, parseInt(id))).limit(1);

    const result = await db
      .update(mediaAccreditation)
      .set({
        status,
        reviewerNotes: reviewerNotes || null,
        reviewedAt: new Date(),
      })
      .where(eq(mediaAccreditation.id, parseInt(id)))
      .returning();

    if (result.length === 0) {
      return NextResponse.json(
        { error: 'Media accreditation application not found' },
        { status: 404 }
      );
    }

    const updated = result[0];
    publishLive('media');
    if (previous && previous.status !== status && (status === 'approved' || status === 'rejected')) {
      sendEmail({ to: updated.email, ...applicationDecision('media', updated.fullName, status === 'approved', reviewerNotes) });
    }

    return NextResponse.json({
      message: 'Media accreditation application updated successfully',
      application: result[0]
    });
  } catch (error) {
    console.error('Error updating media accreditation:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}