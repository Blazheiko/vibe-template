CREATE TYPE "sms_auth_challenge_flow" AS ENUM('register_phone', 'reset_phone', 'link_phone');--> statement-breakpoint
CREATE TYPE "user_app_type" AS ENUM('web', 'pwa');--> statement-breakpoint
CREATE TYPE "user_role" AS ENUM('user', 'admin');--> statement-breakpoint
CREATE TABLE "email_link_verifications" (
	"id" bigserial PRIMARY KEY,
	"user_id" bigint NOT NULL,
	"target_email" varchar(255) NOT NULL,
	"token_hash" varchar(64) NOT NULL CONSTRAINT "email_link_verifications_token_hash_key" UNIQUE,
	"expires_at" timestamp NOT NULL,
	"used_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email_verifications" (
	"id" bigserial PRIMARY KEY,
	"user_id" bigint NOT NULL,
	"token_hash" varchar(64) NOT NULL CONSTRAINT "email_verifications_token_hash_key" UNIQUE,
	"expires_at" timestamp NOT NULL,
	"used_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "password_reset_tokens" (
	"id" bigserial PRIMARY KEY,
	"user_id" bigint NOT NULL,
	"token_hash" varchar(64) NOT NULL CONSTRAINT "password_reset_tokens_token_hash_key" UNIQUE,
	"expires_at" timestamp NOT NULL,
	"used_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sms_auth_challenges" (
	"id" varchar(24) PRIMARY KEY,
	"flow" "sms_auth_challenge_flow" NOT NULL,
	"phone" varchar(20) NOT NULL,
	"code_hash" varchar(255) NOT NULL,
	"provider_request_id" varchar(100),
	"metadata" jsonb DEFAULT 'null',
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"send_count" integer DEFAULT 1 NOT NULL,
	"resend_available_at" timestamp NOT NULL,
	"expires_at" timestamp NOT NULL,
	"confirmed_at" timestamp,
	"invalidated_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_online" (
	"id" bigserial PRIMARY KEY,
	"user_id" bigint NOT NULL,
	"session_id" varchar(255),
	"socket_uuid" varchar(64) NOT NULL UNIQUE,
	"role" "user_role",
	"ip_address" varchar(45),
	"user_agent" text,
	"type_app" "user_app_type",
	"connected_at" timestamp NOT NULL,
	"disconnected_at" timestamp,
	"connection_duration_ms" bigint,
	"close_code" integer,
	"is_first_connection" boolean DEFAULT false NOT NULL,
	"is_last_connection" boolean,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" bigserial PRIMARY KEY,
	"name" varchar(100) NOT NULL,
	"email" varchar(255),
	"email_verified_at" timestamp,
	"password" varchar(255),
	"phone" varchar(20) UNIQUE,
	"avatar" varchar(500),
	"is_admin" boolean DEFAULT false NOT NULL,
	"role" "user_role" DEFAULT 'user'::"user_role" NOT NULL,
	"session_token" varchar(24) NOT NULL UNIQUE,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "email_link_verifications_user_id_idx" ON "email_link_verifications" ("user_id");--> statement-breakpoint
CREATE INDEX "email_verifications_user_id_idx" ON "email_verifications" ("user_id");--> statement-breakpoint
CREATE INDEX "password_reset_tokens_user_id_idx" ON "password_reset_tokens" ("user_id");--> statement-breakpoint
CREATE INDEX "sms_auth_challenges_phone_flow_idx" ON "sms_auth_challenges" ("phone","flow");--> statement-breakpoint
CREATE INDEX "sms_auth_challenges_expires_at_idx" ON "sms_auth_challenges" ("expires_at");--> statement-breakpoint
CREATE INDEX "user_online_user_id_idx" ON "user_online" ("user_id");--> statement-breakpoint
CREATE INDEX "user_online_user_id_connected_at_idx" ON "user_online" ("user_id","connected_at");--> statement-breakpoint
CREATE INDEX "user_online_connected_at_idx" ON "user_online" ("connected_at");--> statement-breakpoint
CREATE INDEX "user_online_disconnected_at_idx" ON "user_online" ("disconnected_at");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_unique_non_null_idx" ON "users" (LOWER("email")) WHERE "email" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "email_link_verifications" ADD CONSTRAINT "email_link_verifications_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "email_verifications" ADD CONSTRAINT "email_verifications_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "user_online" ADD CONSTRAINT "user_online_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;