import { NextRequest, NextResponse } from 'next/server';
import { publishLive } from '@/lib/live';
import { db } from '@/lib/db';
import { mediaAccreditation } from '@/lib/schema';
import { sendEmail, notifyTeam } from '@/lib/email';
import { limitPublicForm } from '@/lib/rate-limit';
import { mediaApplicationReceived, teamNotice } from '@/lib/email-templates';
import { DOCUMENT_TYPES, MAX_DOCUMENT_BYTES, storeFile } from '@/lib/media';

export async function POST(request: NextRequest) {
  const limited = await limitPublicForm(request, 'media');
  if (limited) return limited;
  try {
    if (!db) {
      return NextResponse.json(
        { error: 'Database not configured' },
        { status: 500 }
      );
    }

    const formData = await request.formData();

    // Extract form fields
    const fullName = formData.get('fullName') as string;
    const email = formData.get('email') as string;
    const phone = formData.get('phone') as string;
    const mediaOutlet = formData.get('mediaOutlet') as string;
    const mediaType = formData.get('mediaType') as string;
    const portfolioWebsite = formData.get('portfolioWebsite') as string;
    const socialMediaHandles = formData.get('socialMediaHandles') as string;
    const accreditationCategory = formData.get('accreditationCategory') as string;
    const previousCoverage = formData.get('previousCoverage') as string;
    const interestedAspects = JSON.parse(formData.get('interestedAspects') as string || '[]');
    const audienceReach = formData.get('audienceReach') as string;
    const audienceDescription = formData.get('audienceDescription') as string;
    const agreementsAccepted = JSON.parse(formData.get('agreementsAccepted') as string || '[]');
    const signature = formData.get('signature') as string;

    const proofOfWorkFile = formData.get('proofOfWork');
    const proofOfWork = proofOfWorkFile instanceof File && proofOfWorkFile.size > 0 ? proofOfWorkFile : null;

    // Validate required fields
    if (!fullName || !email || !phone || !mediaOutlet || !mediaType || !portfolioWebsite ||
        !socialMediaHandles || !accreditationCategory || !previousCoverage ||
        interestedAspects.length < 2 || !audienceReach || !audienceDescription ||
        agreementsAccepted.length !== 5 || !signature) {
      return NextResponse.json(
        { error: 'All required fields must be filled out, including at least 2 interested aspects and all 5 agreements' },
        { status: 400 }
      );
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return NextResponse.json(
        { error: 'Please enter a valid email address' },
        { status: 400 }
      );
    }

    // Store the supporting document privately in R2 (only staff can download it).
    let proofOfWorkUrl: string | null = null;
    let proofOfWorkFileName: string | null = null;
    if (proofOfWork) {
      try {
        const key = await storeFile(proofOfWork, 'private/media-accreditation', DOCUMENT_TYPES, MAX_DOCUMENT_BYTES);
        proofOfWorkUrl = `/api/admin/files/${key}`;
        proofOfWorkFileName = proofOfWork.name.slice(0, 255);
      } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? error.message : 'The file could not be uploaded.' }, { status: 400 });
      }
    }

    // Insert media accreditation application
    const result = await db
      .insert(mediaAccreditation)
      .values({
        fullName,
        email,
        phone,
        mediaOutlet,
        mediaType,
        portfolioWebsite,
        socialMediaHandles,
        accreditationCategory,
        previousCoverage,
        interestedAspects,
        audienceReach,
        audienceDescription,
        proofOfWorkUrl,
        proofOfWorkFileName,
        agreementsAccepted,
        signature,
      })
      .returning();

    publishLive('media');
    sendEmail({ to: email, ...mediaApplicationReceived(fullName, mediaOutlet) });
    notifyTeam({
      ...teamNotice('New media accreditation request', [['Name', fullName], ['Email', email], ['Phone', phone], ['Outlet', mediaOutlet], ['Media type', mediaType], ['Category', accreditationCategory], ['Portfolio', portfolioWebsite]], '/admin/dashboard/media'),
      replyTo: email,
    });

    return NextResponse.json(
      {
        message: 'Media accreditation application submitted successfully',
        application: result[0]
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Media accreditation submission error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function GET() {
  try {
    if (!db) {
      return NextResponse.json(
        { error: 'Database not configured' },
        { status: 500 }
      );
    }

    const applications = await db
      .select()
      .from(mediaAccreditation)
      .orderBy(mediaAccreditation.submittedAt);

    return NextResponse.json({ applications });
  } catch (error) {
    console.error('Error fetching media accreditation applications:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}