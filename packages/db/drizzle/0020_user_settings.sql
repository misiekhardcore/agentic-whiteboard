CREATE TABLE "user_settings" (
	"user_id" text PRIMARY KEY NOT NULL,
	"read_aloud" boolean DEFAULT false NOT NULL,
	"read_aloud_voice" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_settings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action
);
