import { sql } from "drizzle-orm";
import { userData } from "@/drizzle/schema";

/** Record the exact feed row with its unread count in the same recipient update. */
export const announcementDeliverySet = (notificationId: number) => ({
  unreadNotifications: sql`${userData.unreadNotifications} + 1`,
  unreadNotificationIds: sql`JSON_ARRAY_APPEND(${userData.unreadNotificationIds}, '$', ${notificationId})`,
});
