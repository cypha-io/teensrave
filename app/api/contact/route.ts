import { NextRequest, NextResponse } from 'next/server';
import { publishLive } from '@/lib/live';
import { db } from '@/lib/db';
import { contactSubmissions } from '@/lib/schema';
import { sendEmail, notifyTeam } from '@/lib/email';
import { limitPublicForm } from '@/lib/rate-limit';
import { contactReceived, teamNotice } from '@/lib/email-templates';

export async function POST(request: NextRequest) {
  const limited = await limitPublicForm(request, 'contact');
  if (limited) return limited;
  try {
    if (!db) {
      return NextResponse.json(
        { error: 'Database not configured' },
        { status: 500 }
      );
    }

    const { firstName, lastName, email, subject, message } = await request.json();

    // Validate required fields
    if (!firstName || !lastName || !email || !subject || !message) {
      return NextResponse.json(
        { error: 'All fields are required' },
        { status: 400 }
      );
    }

    // Basic email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return NextResponse.json(
        { error: 'Invalid email format' },
        { status: 400 }
      );
    }

    // Insert contact submission
    const result = await db
      .insert(contactSubmissions)
      .values({
        firstName,
        lastName,
        email,
        subject,
        message,
      })
      .returning();

    publishLive('contact');
    sendEmail({ to: email, ...contactReceived(firstName, subject) });
    notifyTeam({
      ...teamNotice('New contact message', [['From', `${firstName} ${lastName}`], ['Email', email], ['Subject', subject], ['Message', message]], '/admin/dashboard/support'),
      replyTo: email,
    });

    return NextResponse.json(
      {
        message: 'Contact form submitted successfully',
        submission: result[0]
      },
      { status: 201 }
    );

  } catch (error) {
    console.error('Contact form submission error:', error);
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

    // Get all contact submissions
    const submissions = await db
      .select()
      .from(contactSubmissions)
      .orderBy(contactSubmissions.submittedAt);

    return NextResponse.json({
      submissions,
      total: submissions.length
    });

  } catch (error) {
    console.error('Error fetching contact submissions:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}