ALTER TABLE "appeal_nodes" ADD COLUMN "ruled_on" date;--> statement-breakpoint
ALTER TABLE "appeal_nodes" ADD COLUMN "ruling_document_id" uuid;--> statement-breakpoint
ALTER TABLE "appeal_nodes" ADD CONSTRAINT "appeal_nodes_ruling_document_id_documents_id_fk" FOREIGN KEY ("ruling_document_id") REFERENCES "public"."documents"("id") ON DELETE no action ON UPDATE no action;