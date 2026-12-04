// Adds starter roles, the current event and ticket types if those tables are empty.
// Run with: DOTENV_CONFIG_PATH=.env.local npx tsx scripts/seed-defaults.ts
import "dotenv/config";
import { db } from "@/lib/db";
import { events, roles, ticketTypes } from "@/lib/schema";
import { allPermissions } from "@/lib/permissions";

const viewOnly = allPermissions.filter((p) => p.endsWith(".view"));

async function seed() {
  if (!db) throw new Error("Database not configured");

  if ((await db.select().from(roles).limit(1)).length === 0) {
    await db.insert(roles).values([
      { name: "Administrator", description: "Full access to everything", permissions: allPermissions },
      { name: "Executive", description: "Can see everything and manage events, tasks and volunteers", permissions: [...viewOnly, "events.manage", "tasks.manage", "volunteers.manage"] },
      { name: "Volunteer Lead", description: "Coordinates volunteers and day-of tasks", permissions: ["volunteers.view", "volunteers.manage", "tasks.view", "tasks.manage", "tickets.view"] },
      { name: "Volunteer", description: "Can see their tasks", permissions: ["tasks.view"] },
    ]);
    console.log("Added roles");
  }

  if ((await db.select().from(events).limit(1)).length === 0) {
    await db.insert(events).values({
      name: "Evolution SZN",
      eventDate: "2026-12-29",
      venue: "Untamed Empire",
      timeLabel: "11:00 AM - 10:00 PM",
      ticketUrl: "https://app.chaleapp.org/checkout/259",
      isCurrent: true,
      status: "announced",
    });
    console.log("Added current event");
  }

  if ((await db.select().from(ticketTypes).limit(1)).length === 0) {
    const tiers = [
      ["Regular", "100"],
      ["VIP", "150"],
      ["VVIP", "200"],
    ];
    await db.insert(ticketTypes).values(
      tiers.map(([tier, price], index) => ({ name: "Single Pass", admits: "Admits 1", tier, price, sortOrder: index }))
    );
    console.log("Added ticket types");
  }
}

seed().catch((error) => {
  console.error(error);
  process.exit(1);
});
