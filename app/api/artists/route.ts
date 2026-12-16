import { NextRequest, NextResponse } from 'next/server';
import { publishLive } from '@/lib/live';
import { db } from '@/lib/db';
import { artistApplications } from '@/lib/schema';
import { sendEmail, notifyTeam } from '@/lib/email';
import { field, FieldError, isEmail, withRetry } from '@/lib/form-fields';
import { limitPublicForm } from '@/lib/rate-limit';
import { artistApplicationReceived, teamNotice } from '@/lib/email-templates';

export async function POST(request: NextRequest) {
  const limited = await limitPublicForm(request, 'artists');
  if (limited) return limited;
  try {
    if (!db) {
      return NextResponse.json(
        { error: 'Database not configured' },
        { status: 500 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'The form could not be read. Please refresh the page and try again.' }, { status: 400 });
    }

    const stageName = field(body.stageName, 'Stage name', 255);
    const age = Number(body.age);
    const gender = field(body.gender, 'Gender', 50);
    const phone = field(body.phone, 'Phone number', 50);
    const email = field(body.email, 'Email', 255);
    const city = field(body.city, 'City/town', 255);
    const performanceCategory = field(body.performanceCategory, 'Performance category', 100);
    const styleDescription = field(body.styleDescription, 'Style description', 5000);
    const performanceExperience = field(body.performanceExperience, 'Performance experience', 100);
    const performanceType = field(body.performanceType, 'Performance type', 50);
    const groupName = field(body.groupName, 'Group name', 255, false);
    const socialMediaHandles = field(body.socialMediaHandles, 'Social media handles', 5000);
    const performanceLink = field(body.performanceLink, 'Performance link', 500);
    const previousPerformances = field(body.previousPerformances, 'Previous performances', 5000);
    const performanceImageUrl = field(body.performanceImageUrl, 'Performance image URL', 500, false);
    const signedToManagement = body.signedToManagement;
    const managementInfo = field(body.managementInfo, 'Management info', 5000, false);
    const motivation = field(body.motivation, 'Motivation', 5000);
    const uniqueSellingPoint = field(body.uniqueSellingPoint, 'What makes you stand out', 5000);
    const goals = field(body.goals, 'Goals', 5000);
    const agreementsAccepted = body.agreementsAccepted;

    if (!Number.isInteger(age) || age < 13 || age > 25) {
      return NextResponse.json({ error: 'Age must be a whole number between 13 and 25.' }, { status: 400 });
    }
    if (typeof signedToManagement !== 'boolean' || agreementsAccepted !== true) {
      return NextResponse.json({ error: 'Please answer the management question and accept the agreements.' }, { status: 400 });
    }
    if (!isEmail(email)) {
      return NextResponse.json({ error: 'Please enter a valid email address' }, { status: 400 });
    }

    // Insert artist application
    const result = await withRetry<unknown[]>(() => db
      .insert(artistApplications)
      .values({
        stageName,
        age,
        gender,
        phone,
        email,
        city,
        performanceCategory,
        styleDescription,
        performanceExperience,
        performanceType,
        groupName: groupName || null,
        socialMediaHandles,
        performanceLink,
        previousPerformances,
        performanceImageUrl: performanceImageUrl || null,
        signedToManagement,
        managementInfo: managementInfo || null,
        motivation,
        uniqueSellingPoint,
        goals,
        agreementsAccepted,
      })
      .returning());

    publishLive('artists');
    sendEmail({ to: email, ...artistApplicationReceived(stageName) });
    notifyTeam({
      ...teamNotice('New artist application', [['Stage name', stageName], ['Email', email], ['Phone', phone], ['City', city], ['Category', performanceCategory], ['Performance link', performanceLink]], '/admin/dashboard/artists'),
      replyTo: email,
    });

    return NextResponse.json(
      {
        message: 'Artist application submitted successfully',
        application: result[0]
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof FieldError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('Artist application submission error:', error);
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
      .from(artistApplications)
      .orderBy(artistApplications.submittedAt);

    return NextResponse.json({ applications });
  } catch (error) {
    console.error('Error fetching artist applications:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}