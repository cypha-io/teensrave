import { NextRequest, NextResponse } from 'next/server';
import { publishLive } from '@/lib/live';
import { db } from '@/lib/db';
import { inArray } from 'drizzle-orm';
import { shopItems, shopOrders } from '@/lib/schema';
import { sendEmail } from '@/lib/email';
import { orderConfirmation } from '@/lib/email-templates';

type OrderLine = { itemId?: number; name?: string; quantity?: number; price?: number | string };

async function orderLines(items: unknown) {
  const list = (Array.isArray(items) ? items : []) as OrderLine[];
  const ids = list.map((line) => Number(line.itemId)).filter((id) => Number.isInteger(id) && id > 0);
  const names = new Map<number, string>();
  if (ids.length > 0) {
    const rows: { id: number; name: string }[] = await db.select({ id: shopItems.id, name: shopItems.name }).from(shopItems).where(inArray(shopItems.id, ids));
    for (const row of rows) names.set(row.id, row.name);
  }
  return list.map((line) => ({
    name: line.name || names.get(Number(line.itemId)) || `Item ${line.itemId ?? ''}`.trim(),
    quantity: Number(line.quantity) || 1,
    price: Number(line.price) || 0,
  }));
}

export async function POST(request: NextRequest) {
  try {
    if (!db) {
      return NextResponse.json(
        { error: 'Database not configured' },
        { status: 500 }
      );
    }

    const {
      customerName,
      customerEmail,
      customerPhone,
      items,
      totalAmount,
      paymentMethod,
      shippingAddress,
      orderNotes,
    } = await request.json();

    // Validate required fields
    if (!customerName || !customerEmail || !items || !totalAmount) {
      return NextResponse.json(
        { error: 'Customer name, email, items, and total amount are required' },
        { status: 400 }
      );
    }

    // Insert shop order
    const result = await db
      .insert(shopOrders)
      .values({
        customerName,
        customerEmail,
        customerPhone: customerPhone || null,
        items,
        totalAmount,
        paymentMethod: paymentMethod || null,
        shippingAddress: shippingAddress || null,
        orderNotes: orderNotes || null,
      })
      .returning();

    publishLive('shop');
    try {
      sendEmail({ to: customerEmail, ...orderConfirmation(result[0], await orderLines(items)) });
    } catch (error) {
      console.error('Could not prepare the order email:', error);
    }

    return NextResponse.json(
      {
        message: 'Order placed successfully',
        order: result[0]
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Shop order submission error:', error);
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

    const orders = await db
      .select()
      .from(shopOrders)
      .orderBy(shopOrders.orderedAt);

    return NextResponse.json({ orders });
  } catch (error) {
    console.error('Error fetching shop orders:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}