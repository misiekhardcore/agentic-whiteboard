ALTER TABLE "credit_reservation" ADD CONSTRAINT "credit_reservation_owner_fk" FOREIGN KEY ("owner_type","owner_id") REFERENCES "entitlement"("owner_type","owner_id") ON DELETE cascade;
