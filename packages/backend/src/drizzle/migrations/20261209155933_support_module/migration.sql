-- Own SQL of the support module (pgvector), outside the Drizzle snapshot: the first statements of
-- the module's migration. The DO block stops the migration with a hint before any table is made:
--   1. `vector` is not in pg_available_extensions: the server has no pgvector files;
--   2. available, not installed in this database, and CREATE EXTENSION is refused to this role;
--   3. already installed, or this role may install it: the block passes, CREATE EXTENSION follows.
-- Case 2 is probed by installing the extension in a subtransaction: the server decides who may,
-- including managed services whose admin role is not a superuser.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
        RETURN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector') THEN
        RAISE EXCEPTION 'support module: the PostgreSQL server has no pgvector extension (vector is not in pg_available_extensions)'
            USING HINT = 'Run PostgreSQL with pgvector: POSTGRES_IMAGE=pgvector/pgvector:pg16 for Docker Compose, or install pgvector on the server.';
    END IF;
    BEGIN
        CREATE EXTENSION vector;
    EXCEPTION WHEN insufficient_privilege THEN
        RAISE EXCEPTION 'support module: role "%" may not install the vector extension in database "%"', current_user, current_database()
            USING HINT = 'Ask the database administrator to run CREATE EXTENSION vector in this database, then run the migration again.';
    END;
END
$$;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TYPE "chat_role" AS ENUM('user', 'assistant');--> statement-breakpoint
CREATE TABLE "support_chat_history" (
	"id" bigserial PRIMARY KEY,
	"user_id" bigint NOT NULL,
	"role" "chat_role" NOT NULL,
	"content" text NOT NULL,
	"screenshots" jsonb,
	"client_message_id" varchar(64),
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "support_knowledge_base" (
	"id" bigserial PRIMARY KEY,
	"title" varchar(255) NOT NULL,
	"content" text NOT NULL,
	"category" varchar(100),
	"embedding" vector(1536),
	"screenshot_key" varchar(500),
	"screenshot_mime" varchar(50),
	"content_version" integer DEFAULT 1 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "support_chat_history_user_created_idx" ON "support_chat_history" ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "support_chat_history_client_message_uidx" ON "support_chat_history" ("user_id","client_message_id");--> statement-breakpoint
CREATE INDEX "support_kb_category_idx" ON "support_knowledge_base" ("category");--> statement-breakpoint
ALTER TABLE "support_chat_history" ADD CONSTRAINT "support_chat_history_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;