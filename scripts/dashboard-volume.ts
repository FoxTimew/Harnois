import type { Client } from "pg";

/** Synthetic, isolated performance data. Never used by a demo or production seed. */
export async function createDashboardVolume(
  client: Client,
  prefix: string,
  searchColumns = true,
) {
  const search = (expression: string) =>
    searchColumns ? `,${expression}` : "";
  const column = searchColumns ? ',"searchText"' : "";
  const exec = (sql: string) => client.query(sql, [prefix]);
  await client.query("BEGIN");
  try {
    await exec(
      `INSERT INTO "Organization" (id,name,"updatedAt") SELECT $1||'org'||n,'Organisation fictive '||$1||n,now() FROM generate_series(1,2)n`,
    );
    await exec(
      `INSERT INTO "Location" (id,name,"updatedAt") SELECT $1||'site'||n,'Site fictif '||$1||n,now() FROM generate_series(1,2)n`,
    );
    await exec(
      `INSERT INTO "Department" (id,name,"organizationId","updatedAt") SELECT $1||'dept'||n,'Pôle fictif '||$1||n,$1||'org'||n,now() FROM generate_series(1,2)n`,
    );
    await exec(
      `INSERT INTO "Employee" (id,"firstName","lastName",email,"searchText",status,"organizationId","departmentId","locationId","updatedAt") SELECT $1||'emp'||n,'Céline','Volume '||lpad(n::text,4,'0'),$1||n||'@example.invalid','celine volume '||lpad(n::text,4,'0'),CASE WHEN n%20=0 THEN 'LEFT' ELSE 'ACTIVE' END::"EmployeeStatus",$1||'org'||(1+n%2),$1||'dept'||(1+n%2),$1||'site'||(1+n%2),now() FROM generate_series(1,500)n`,
    );
    await exec(
      `INSERT INTO "Category" (id,name,"updatedAt") SELECT $1||'cat'||n,'Catégorie fictive '||$1||n,now() FROM generate_series(1,5)n`,
    );
    await exec(
      `INSERT INTO "Supplier" (id,name,"updatedAt"${column}) SELECT $1||'supplier'||n,'Fournisseur volume '||$1||n,now()${search("'fournisseur volume '||$1||n")} FROM generate_series(1,20)n`,
    );
    await exec(
      `INSERT INTO "Equipment" (id,"assetTag",name,"searchText",status,"categoryId","supplierId","locationId","purchasePrice","purchaseDate","depreciationMonths","warrantyEndDate","updatedAt") SELECT $1||'eq'||n,$1||'TEST-'||lpad(n::text,6,'0'),'Portable volume '||n,'portable volume '||n||' '||$1||'test-'||lpad(n::text,6,'0'),CASE WHEN n<=1000 THEN 'ASSIGNED' WHEN n<=1500 THEN 'LOANED' WHEN n%10=0 THEN 'RETIRED' WHEN n%7=0 THEN 'LOST' WHEN n%5=0 THEN 'IN_REPAIR' ELSE 'IN_STOCK' END::"EquipmentStatus",$1||'cat'||(1+n%5),$1||'supplier'||(1+n%20),$1||'site'||(1+n%2),CASE WHEN n%15=0 THEN NULL ELSE 800+n%1000 END,current_date-(n%1500),36,current_date+(n%120)-30,now() FROM generate_series(1,3000)n`,
    );
    await exec(
      `INSERT INTO "EquipmentAssignment" (id,"equipmentId","employeeId",kind,"expectedReturnDate") SELECT $1||'assignment'||n,$1||'eq'||n,$1||'emp'||(1+(n-1)%500),CASE WHEN n<=1000 THEN 'PERMANENT' ELSE 'LOAN' END::"EquipmentAssignmentKind",CASE WHEN n>1000 THEN current_date+(n%30)-15 ELSE NULL END FROM generate_series(1,1500)n`,
    );
    await exec(
      `INSERT INTO "Software" (id,name,vendor,"updatedAt"${column}) SELECT $1||'sw'||n,'Logiciel volume '||$1||n,'Éditeur fictif',now()${search("'logiciel volume editeur fictif '||$1||n")} FROM generate_series(1,20)n`,
    );
    await exec(
      `INSERT INTO "SoftwarePlan" (id,name,"softwareId","updatedAt") SELECT $1||'plan'||n,'Offre volume '||n,$1||'sw'||(1+n%20),now() FROM generate_series(1,100)n`,
    );
    await exec(
      `INSERT INTO "Subscription" (id,"planId","organizationId",seats,"unitPrice","billingCycle",status,"startDate","endDate","renewalDate","autoRenew","updatedAt") SELECT $1||'sub'||n,$1||'plan'||n,$1||'org'||(1+n%2),25,CASE WHEN n%10=0 THEN 0 ELSE 10+n END,CASE WHEN n%5=0 THEN 'YEARLY' ELSE 'MONTHLY' END::"BillingCycle",CASE WHEN n%10=0 THEN 'TRIAL' WHEN n%13=0 THEN 'CANCELLED' ELSE 'ACTIVE' END::"SubscriptionStatus",current_date-400,CASE WHEN n%9=0 THEN current_date-1 ELSE NULL END,current_date+(n%90)-30,true,now() FROM generate_series(1,100)n`,
    );
    await exec(
      `INSERT INTO "License" (id,"subscriptionId","employeeId","updatedAt") SELECT $1||'license'||n,$1||'sub'||(1+(n-1)/20),$1||'emp'||(1+(n-1)%500),now() FROM generate_series(1,2000)n`,
    );
    await exec(
      `INSERT INTO "SoftwareAccount" (id,identifier,"softwareId","isShared","mfaEnabled","lastReviewedAt","updatedAt"${column}) SELECT $1||'account'||n,'Compte volume '||$1||n,$1||'sw'||(1+n%20),true,n%3=0,CASE WHEN n%5=0 THEN NULL ELSE now()-make_interval(days=>n%180) END,now()${search("'compte volume '||$1||n")} FROM generate_series(1,1500)n`,
    );
    await exec(
      `INSERT INTO "AccountAccess" (id,"accountId","employeeId") SELECT $1||'access'||n,$1||'account'||(1+(n-1)/2),$1||'emp'||(1+(n-1)%500) FROM generate_series(1,3000)n`,
    );
    await exec(
      `INSERT INTO "Invoice" (id,number,"supplierId","issueDate","dueDate","amountExclTax","taxAmount","amountInclTax",status,"updatedAt"${column}) SELECT $1||'invoice'||n,'FAC-VOL-'||$1||n,$1||'supplier'||(1+n%20),current_date-(n%400),current_date-(n%400)+30,100+n%1000,(100+n%1000)*0.20,(100+n%1000)*1.20,CASE WHEN n%10=0 THEN 'CANCELLED' WHEN n%3=0 THEN 'PENDING' ELSE 'PAID' END::"InvoiceStatus",now()${search("'fac-vol-'||$1||n")} FROM generate_series(1,5000)n`,
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
  for (const name of [
    "Employee",
    "Equipment",
    "EquipmentAssignment",
    "Software",
    "SoftwarePlan",
    "Subscription",
    "License",
    "SoftwareAccount",
    "AccountAccess",
    "Invoice",
    "Supplier",
  ])
    await client.query(`ANALYZE "${name}"`);
}
export async function removeDashboardVolume(client: Client, prefix: string) {
  // Only this run's generated IDs; existing test records are preserved.
  for (const name of [
    "Invoice",
    "AccountAccess",
    "SoftwareAccount",
    "License",
    "Subscription",
    "SoftwarePlan",
    "Software",
    "EquipmentAssignment",
    "Equipment",
    "Supplier",
    "Category",
    "Employee",
    "Department",
    "Location",
    "Organization",
  ])
    await client.query(`DELETE FROM "${name}" WHERE id LIKE $1`, [
      prefix + "%",
    ]);
}
