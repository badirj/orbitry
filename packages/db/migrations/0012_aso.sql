CREATE TABLE "aso_keywords" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"app_id" text NOT NULL,
	"term" text NOT NULL,
	"country" text NOT NULL,
	"difficulty" integer,
	"leaders" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"last_checked_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "aso_ranks" (
	"keyword_id" text NOT NULL,
	"date" date NOT NULL,
	"ios_app_store_id" text NOT NULL,
	"rank" integer,
	"results" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "aso_ranks_keyword_id_date_ios_app_store_id_pk" PRIMARY KEY("keyword_id","date","ios_app_store_id")
);
--> statement-breakpoint
CREATE TABLE "store_events" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"ios_app_store_id" text NOT NULL,
	"country" text NOT NULL,
	"app_name" text NOT NULL,
	"kind" text NOT NULL,
	"from_value" text,
	"to_value" text,
	"detail" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "store_snapshots" (
	"workspace_id" text NOT NULL,
	"ios_app_store_id" text NOT NULL,
	"country" text NOT NULL,
	"date" date NOT NULL,
	"name" text NOT NULL,
	"version" text,
	"rating" double precision,
	"rating_count" integer,
	"price" double precision,
	"currency" text,
	"release_notes" text,
	"version_released_at" timestamp with time zone,
	"icon_url" text,
	"screenshot_urls" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "store_snapshots_workspace_id_ios_app_store_id_country_date_pk" PRIMARY KEY("workspace_id","ios_app_store_id","country","date")
);
--> statement-breakpoint
ALTER TABLE "aso_keywords" ADD CONSTRAINT "aso_keywords_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aso_keywords" ADD CONSTRAINT "aso_keywords_app_id_apps_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."apps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aso_ranks" ADD CONSTRAINT "aso_ranks_keyword_id_aso_keywords_id_fk" FOREIGN KEY ("keyword_id") REFERENCES "public"."aso_keywords"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_events" ADD CONSTRAINT "store_events_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_snapshots" ADD CONSTRAINT "store_snapshots_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "aso_keywords_unique_idx" ON "aso_keywords" USING btree ("app_id","term","country");--> statement-breakpoint
CREATE INDEX "aso_keywords_workspace_idx" ON "aso_keywords" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "store_events_workspace_idx" ON "store_events" USING btree ("workspace_id","at");