CREATE TYPE "push_notification_status" AS ENUM('SENT', 'FAILED', 'PENDING');--> statement-breakpoint
CREATE TABLE "push_notifications_log" (
	"id" bigserial PRIMARY KEY,
	"user_id" bigint,
	"subscription_id" bigint,
	"message_title" varchar(255),
	"message_body" text,
	"message_data" jsonb,
	"sent_at" timestamp DEFAULT now() NOT NULL,
	"status" "push_notification_status",
	"error_message" text,
	"response_data" jsonb
);
--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"id" bigserial PRIMARY KEY,
	"user_id" bigint NOT NULL,
	"endpoint" varchar(500) NOT NULL UNIQUE,
	"p256dh_key" text NOT NULL,
	"auth_key" text NOT NULL,
	"user_agent" text,
	"ip_address" varchar(45),
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"last_used_at" timestamp,
	"device_type" varchar(50),
	"browser_name" varchar(100),
	"browser_version" varchar(50),
	"os_name" varchar(100),
	"os_version" varchar(50),
	"timezone" varchar(50)
);
--> statement-breakpoint
CREATE INDEX "push_notifications_log_user_id_fkey" ON "push_notifications_log" ("user_id");--> statement-breakpoint
CREATE INDEX "push_notifications_log_subscription_id_fkey" ON "push_notifications_log" ("subscription_id");--> statement-breakpoint
CREATE INDEX "push_subscriptions_user_id_fkey" ON "push_subscriptions" ("user_id");--> statement-breakpoint
ALTER TABLE "push_notifications_log" ADD CONSTRAINT "push_notifications_log_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "push_notifications_log" ADD CONSTRAINT "push_notifications_log_ckge9K4GVKeW_fkey" FOREIGN KEY ("subscription_id") REFERENCES "push_subscriptions"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;