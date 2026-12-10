CREATE TABLE "oauth_accounts" (
	"id" bigserial PRIMARY KEY,
	"user_id" bigint NOT NULL,
	"provider" varchar(50) NOT NULL,
	"provider_user_id" varchar(255) NOT NULL,
	"provider_email" varchar(255),
	"provider_name" varchar(255),
	"provider_avatar" varchar(500),
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "oauth_accounts_provider_provider_user_id_key" UNIQUE("provider","provider_user_id")
);
--> statement-breakpoint
CREATE TABLE "oauth_link_verifications" (
	"id" bigserial PRIMARY KEY,
	"user_id" bigint NOT NULL,
	"provider" varchar(50) NOT NULL,
	"provider_user_id" varchar(255) NOT NULL,
	"provider_email" varchar(255) NOT NULL,
	"provider_name" varchar(255),
	"provider_avatar" varchar(500),
	"target_email" varchar(255) NOT NULL,
	"session_binding_hash" varchar(64) NOT NULL,
	"token_hash" varchar(64) NOT NULL CONSTRAINT "oauth_link_verifications_token_hash_key" UNIQUE,
	"expires_at" timestamp NOT NULL,
	"used_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "oauth_accounts_user_id_fkey" ON "oauth_accounts" ("user_id");--> statement-breakpoint
CREATE INDEX "oauth_link_verifications_user_id_provider_idx" ON "oauth_link_verifications" ("user_id","provider");--> statement-breakpoint
CREATE INDEX "oauth_link_verifications_expires_at_idx" ON "oauth_link_verifications" ("expires_at");--> statement-breakpoint
ALTER TABLE "oauth_accounts" ADD CONSTRAINT "oauth_accounts_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "oauth_link_verifications" ADD CONSTRAINT "oauth_link_verifications_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;