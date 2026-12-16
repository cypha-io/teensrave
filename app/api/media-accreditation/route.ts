import { NextRequest, NextResponse } from 'next/server';
import { publishLive } from '@/lib/live';
import { db } from '@/lib/db';
import { mediaAccreditation } from '@/lib/schema';
import { sendEmail, notifyTeam } from '@/lib/email';
import { limitPublicForm } from '@/lib/rate-limit';
import { mediaApplicationReceived, teamNotice } from '@/lib/email-templates';
import { field, FieldError, isEmail, stringList, withRetry } from '@/lib/form-fields';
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

    const fullName = field(formData.get('fullName'), 'Full name', 255);
    const email = field(formData.get('email'), 'Email', 255);
    const phone = field(formData.get('phone'), 'Phone number', 50);
    const mediaOutlet = field(formData.get('mediaOutlet'), 'Media outlet', 255);
    const mediaType = field(formData.get('mediaType'), 'Media type', 100);
    const portfolioWebsite = field(formData.get('portfolioWebsite'), 'Portfolio/website link', 500);
    const socialMediaHandles = field(formData.get('socialMediaHandles'), 'Social media handles', 5000);
    const accreditationCategory = field(formData.get('accreditationCategory'), 'Accreditation category', 100);
    const previousCoverage = field(formData.get('previousCoverage'), 'Previous coverage', 5000);
    const interestedAspects = stringList(formData.get('interestedAspects'));
    const audienceReach = field(formData.get('audienceReach'), 'Audience reach', 100);
    const audienceDescription = field(formData.get('audienceDescription'), 'Audience description', 5000);
    const agreementsAccepted = stringList(formData.get('agreementsAccepted'));
    const signature = field(formData.get('signature'), 'Signature', 255);

    const proofOfWorkFile = formData.get('proofOfWork');
    const proofOfWork = proofOfWorkFile instanceof File && proofOfWorkFile.size > 0 ? proofOfWorkFile : null;

    // The form asks for at least one aspect; this used to demand two, so valid forms were rejected.
    if (interestedAspects.length < 1 || agreementsAccepted.length !== 5) {
      return NextResponse.json(
        { error: 'Please choose at least one aspect to capture and accept all 5 agreements.' },
        { status: 400 }
      );
    }

    if (!isEmail(email)) {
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
    const result = await withRetry<unknown[]>(() => db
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
      .returning());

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
    if (error instanceof FieldError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('Media accreditation submission error:', error);
    return NextResponse.json(
      { error: 'We could not save your application just now. Please try again in a minute.' },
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